// The Conductor — the domain-critical turn-taking core (DESIGN §4).
//
// This module is PURE: given the current log, the roster, who's already
// generating, the trigger, and an RNG, it returns who should speak now. It owns
// no timers and no I/O — the store drives ticks and runs the chosen personas.
// Purity is what makes the social dynamics unit-testable with a pinned RNG.

import type { ConductorConfig, Message, Persona, Reason, TurnCandidate } from './types';

/** What prompted a tick: a new message, or the room going quiet. */
export type Trigger = 'message' | 'idle';

/** Base priority by reason — the dominant term in a candidate's score (§4.2). */
export const BASE: Record<Reason, number> = {
  mention: 100, // their nick (or alias) appears in the latest message
  question: 60, // latest message is a question AND matches their interests
  reply: 50, // a human spoke and nobody else had cause to answer (§4.4)
  event: 40, // a topic they care about surfaced in the latest message
  idle: 20, // the room has been quiet past idleMs
};

export const DEFAULT_CONDUCTOR_CONFIG: ConductorConfig = {
  idleMsMin: 4_000,
  idleMsMax: 60_000,
  idleBackoff: 2,
  maxConcurrent: 2,
  minScore: 25,
  monologueCap: 3, // of the last MONOLOGUE_WINDOW messages
  chattinessWeight: 15,
  jitterMax: 10,
  presenceMs: 90_000,
  dmGapMs: 600_000,
};

/**
 * Bursty idle pacing (§4.1): the delay before the next idle turn. While the room
 * is "hot" (streak 0) gaps sit at idleMsMin; each consecutive idle-driven turn
 * multiplies the gap by idleBackoff up to idleMsMax, so bursts of chatter decay
 * into a lull. A human message resets the streak (the caller's job). ±30% jitter
 * keeps the rhythm from feeling metronomic.
 *
 * @param idleStreak - Idle-driven turns since the last human message.
 * @param config - The Conductor's tuning.
 * @param rng - The random source, for the jitter.
 * @returns The delay, in milliseconds.
 */
export function nextIdleDelay(
  idleStreak: number,
  config: ConductorConfig,
  rng: () => number = Math.random,
): number {
  const base = Math.min(config.idleMsMin * Math.pow(config.idleBackoff, idleStreak), config.idleMsMax);
  return Math.round(base * (0.7 + rng() * 0.6));
}

const MONOLOGUE_WINDOW = 5;

const WH_QUESTION =
  /^(what|why|how|who|whom|whose|where|when|which|can|could|would|will|do|does|did|is|are|am|should|shall|may|might)\b/i;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whole-token regex via lookarounds — unlike \b this also works for tokens that
 * start/end with a non-word char ("c++", ".net", a name like "*Mira*").
 *
 * @param token - The token to match.
 * @returns A case-insensitive regex.
 */
function wholeToken(token: string): RegExp {
  return new RegExp(`(?<!\\w)${escapeRegExp(token)}(?!\\w)`, 'i');
}

// --- Pure predicates (exported for testing) ---

/**
 * Whole-token, case-insensitive containment — also used to highlight lines that
 * mention your nick (DESIGN §12.1).
 *
 * @param text - The text to search.
 * @param token - The token; a blank one never matches.
 * @returns Whether the text contains it.
 */
export function containsToken(text: string, token: string): boolean {
  return token.trim().length > 0 && wholeToken(token.trim()).test(text);
}

/**
 * Whole-word, case-insensitive match of the persona's name or any alias.
 *
 * @param text - The text to search.
 * @param persona - The persona.
 * @returns Whether it names them.
 */
export function mentionsPersona(text: string, persona: Persona): boolean {
  const names = [persona.name, ...(persona.aliases ?? [])];
  return names.some((n) => wholeToken(n).test(text));
}

/**
 * Heuristic: ends with '?' or opens with a wh-/aux question word.
 *
 * @param text - The line.
 * @returns Whether it reads as a question.
 */
export function isQuestion(text: string): boolean {
  const t = text.trim();
  return t.endsWith('?') || WH_QUESTION.test(t);
}

/**
 * Any of the persona's interest keywords appears as a whole word.
 *
 * @param text - The line.
 * @param persona - The persona.
 * @returns Whether it touches one of their interests.
 */
export function matchesInterest(text: string, persona: Persona): boolean {
  return persona.interests.some((k) => wholeToken(k).test(text));
}

/**
 * The message a reaction tick should evaluate: the newest finalized, non-system
 * line. `messages.at(-1)` is wrong when a pending placeholder or a system notice
 * landed after the reply — mentions inside that reply would be silently lost.
 *
 * @param messages - The channel's log, oldest first.
 * @returns The message, or undefined if there is none.
 */
export function triggerMessage(messages: Message[]): Message | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m.pending && m.author !== 'system' && m.text.trim().length > 0) return m;
  }
  return undefined;
}

/**
 * How many messages have been appended since this persona last spoke (∞ if never).
 *
 * @param messages - The channel's log, oldest first.
 * @param personaId - The persona.
 * @returns The count, or `Infinity` if they haven't spoken.
 */
export function messagesSinceLastSpoke(messages: Message[], personaId: string): number {
  for (let i = messages.length - 1, n = 0; i >= 0; i--, n++) {
    if (messages[i].author === personaId) return n;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * Cooldown length in turns: talkative → 2, reserved → 6 (§4.4).
 *
 * @param persona - The persona.
 * @returns The cooldown, in turns.
 */
export function cooldownTurns(persona: Persona): number {
  return Math.round(2 + (1 - persona.temperament.talkativeness) * 4);
}

/**
 * `relaxed` drops the cooldown to its floor: only "you were the last to speak".
 *
 * @param messages - The channel's log, oldest first.
 * @param persona - The persona.
 * @param relaxed - True to apply only the floor.
 * @returns Whether they must wait.
 */
function onCooldown(messages: Message[], persona: Persona, relaxed = false): boolean {
  return messagesSinceLastSpoke(messages, persona.id) < (relaxed ? 1 : cooldownTurns(persona));
}

/**
 * Count this persona's messages within the recent window.
 *
 * @param messages - The channel's log, oldest first.
 * @param personaId - The persona.
 * @param window - How many recent messages count; defaults to five.
 * @returns The count.
 */
export function recentAuthorCount(
  messages: Message[],
  personaId: string,
  window = MONOLOGUE_WINDOW,
): number {
  return messages.slice(-window).filter((m) => m.author === personaId).length;
}

function monologuing(messages: Message[], personaId: string, config: ConductorConfig): boolean {
  return recentAuthorCount(messages, personaId) >= config.monologueCap;
}

// --- Candidate generation + selection ---

/**
 * Everything the Conductor decides from: the roster, the log, the trigger, who is already
 * replying, and its tuning.
 */
export interface SelectContext {
  personas: Persona[];
  messages: Message[];
  trigger: Trigger;
  generating: ReadonlySet<string>;
  config: ConductorConfig;
  /** Injectable for deterministic tests; defaults to Math.random. */
  rng?: () => number;
  /**
   * Guarantee a human's line an answer (default true). Off in a shared room with
   * several humans, who are often talking to each other.
   */
  answerHumans?: boolean;
}

/**
 * The single best candidate for one persona, or null if it has no reason to speak.
 *
 * @param persona - The persona.
 * @param ctx - The room as the Conductor sees it.
 * @param rng - The random source, for the score's jitter.
 * @returns The candidate, or null.
 */
export function candidateFor(
  persona: Persona,
  ctx: SelectContext,
  rng: () => number,
): TurnCandidate | null {
  let reason: Reason | null = null;

  if (ctx.trigger === 'idle') {
    reason = 'idle';
  } else {
    const latest = triggerMessage(ctx.messages);
    // Never react to your own message (also enforced by cooldown).
    if (latest && latest.author !== persona.id) {
      if (mentionsPersona(latest.text, persona)) reason = 'mention';
      else if (isQuestion(latest.text) && matchesInterest(latest.text, persona)) reason = 'question';
      else if (matchesInterest(latest.text, persona)) reason = 'event';
    }
  }

  if (!reason) return null;

  const score =
    BASE[reason] +
    persona.temperament.talkativeness * ctx.config.chattinessWeight +
    rng() * ctx.config.jitterMax;

  return { personaId: persona.id, reason, score };
}

/**
 * Authors that are people at a keyboard: you, or a networked human ("human:2").
 *
 * @param author - A message's author.
 * @returns Whether a person wrote it.
 */
export function isHumanAuthor(author: string): boolean {
  return author === 'user' || author.startsWith('human:');
}

function collectCandidates(ctx: SelectContext, rng: () => number, relaxed: boolean): TurnCandidate[] {
  // A human naming a persona always gets an answer: cooldown and the monologue cap
  // exist to stop personas ping-ponging, not to make them ignore you.
  const latest = ctx.trigger === 'message' ? triggerMessage(ctx.messages) : undefined;
  const humanLine = latest && isHumanAuthor(latest.author) ? latest : undefined;
  const candidates: TurnCandidate[] = [];
  for (const persona of ctx.personas) {
    if (ctx.generating.has(persona.id)) continue;
    const addressed = !!humanLine && mentionsPersona(humanLine.text, persona);
    if (!addressed && onCooldown(ctx.messages, persona, relaxed)) continue;
    if (!addressed && monologuing(ctx.messages, persona.id, ctx.config)) continue;

    const candidate = candidateFor(persona, ctx, rng);
    if (candidate && candidate.score >= ctx.config.minScore) candidates.push(candidate);
  }
  return candidates;
}

/** How far back "you were just talking with them" reaches, in spoken lines. */
const REPLY_LOOKBACK = 3;

/**
 * Who answers a human's line that gave nobody a reason to speak. First choice is
 * whoever they were just talking with — "what do you mean?" is for the last person
 * who spoke. Otherwise the most talkative persona free to answer. Cooldown and the
 * monologue cap don't apply: those keep personas from ping-ponging with each other.
 *
 * @param ctx - The room as the Conductor sees it.
 * @param rng - The random source.
 * @returns The candidate, or null when the latest line isn't a human's or is already
 *   being answered.
 */
function answerToHuman(ctx: SelectContext, rng: () => number): TurnCandidate | null {
  const latest = triggerMessage(ctx.messages);
  if (!latest || !isHumanAuthor(latest.author)) return null;
  // Someone is already typing a reply to it — one answer, not a pile-on.
  if (ctx.messages.slice(ctx.messages.lastIndexOf(latest) + 1).some((m) => m.pending)) return null;
  const free = ctx.personas.filter((p) => !ctx.generating.has(p.id));
  if (free.length === 0) return null;
  const score = (p: Persona) =>
    BASE.reply + p.temperament.talkativeness * ctx.config.chattinessWeight + rng() * ctx.config.jitterMax;

  const spoken = ctx.messages.filter((m) => !m.pending && m.author !== 'system' && m.text.trim());
  const before = spoken.slice(0, spoken.lastIndexOf(latest)).slice(-REPLY_LOOKBACK).reverse();
  const partner = before.map((m) => free.find((p) => p.id === m.author)).find((p) => !!p);
  if (partner) return { personaId: partner.id, reason: 'reply', score: score(partner) };

  const ranked = free.map((p) => ({ personaId: p.id, reason: 'reply' as const, score: score(p) }));
  ranked.sort((a, b) => b.score - a.score);
  return ranked[0];
}

/**
 * Decide who speaks this tick (§4.4): generate + score candidates, drop those
 * on cooldown / monologuing / below minScore, sort by score, and return up to
 * the available concurrency slots — exactly one on an idle tick.
 *
 * @param ctx - The room as the Conductor sees it.
 * @returns The speakers, best first; empty when no slot is free or nobody has a reason.
 */
export function selectSpeakers(ctx: SelectContext): TurnCandidate[] {
  const rng = ctx.rng ?? Math.random;
  const slots = ctx.config.maxConcurrent - ctx.generating.size;
  if (slots <= 0) return [];

  let candidates = collectCandidates(ctx, rng, false);
  // A person in the room is never met with silence. "Hi everyone" names nobody, asks
  // nothing, and matches no interest, so by the rules above nobody had a reason to
  // answer and the line sat there until the idle timer happened by.
  if (candidates.length === 0 && ctx.trigger === 'message' && ctx.answerHumans !== false) {
    const answer = answerToHuman(ctx, rng);
    if (answer) candidates = [answer];
  }
  // Cooldowns must never silence a whole room. They're counted in turns, and a small
  // channel (#library has two people, #arcade three) runs out of rested speakers within
  // one round — then nobody could talk until a human did. So on an idle tick where
  // everyone is cooling down, the floor drops to "not whoever spoke last". Reactions
  // to a message keep the full cooldown, which is what stops ping-pong.
  if (candidates.length === 0 && ctx.trigger === 'idle') {
    candidates = collectCandidates(ctx, rng, true);
  }

  candidates.sort((a, b) => b.score - a.score);

  const limit = ctx.trigger === 'idle' ? 1 : slots;
  return candidates.slice(0, Math.min(limit, slots));
}
