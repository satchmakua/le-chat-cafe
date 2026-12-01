// Pure helpers for the Playground (DESIGN §6.7). The store orchestrates; these
// are the testable bits: persona override merging, timeline forking, regenerate
// targeting, and the A/B one-shot prompt.

import type { ChatTurn } from '../llm/provider';
import type { Message, Persona } from '../core/types';

/**
 * Apply a (possibly partial) edit onto a base persona; nested objects merge.
 *
 * @param base - The persona.
 * @param patch - The edit.
 * @returns The merged persona.
 */
export function mergePersona(base: Persona, patch: Partial<Persona>): Persona {
  return {
    ...base,
    ...patch,
    params: { ...base.params, ...(patch.params ?? {}) },
    temperament: { ...base.temperament, ...(patch.temperament ?? {}) },
  };
}

/**
 * Fork at a message: keep up to and including `id`, return the rest as removed.
 *
 * @param messages - The log, oldest first.
 * @param id - The message to fork at.
 * @returns The kept and removed messages; nothing is removed if `id` isn't found.
 */
export function truncateAfter(
  messages: Message[],
  id: string,
): { kept: Message[]; removed: Message[] } {
  const i = messages.findIndex((m) => m.id === id);
  if (i < 0) return { kept: messages, removed: [] };
  return { kept: messages.slice(0, i + 1), removed: messages.slice(i + 1) };
}

/**
 * The most recent persona message — the regenerate target. Skips user, system,
 * and remote-human lines, else /regen silently no-ops after a system notice.
 *
 * @param messages - The log, oldest first.
 * @returns The message, or undefined if no persona has spoken.
 */
export function lastPersonaMessage(messages: Message[]): Message | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (
      m.author !== 'user' &&
      m.author !== 'system' &&
      !m.author.startsWith('human:') &&
      m.text.trim().length > 0
    ) {
      return m;
    }
  }
  return undefined;
}

/**
 * One-shot prompt for an A/B comparison — no room transcript, just the prompt.
 *
 * @param persona - The persona.
 * @param prompt - What to reply to.
 * @returns The chat turns.
 */
export function buildABPrompt(persona: Persona, prompt: string): ChatTurn[] {
  return [
    {
      role: 'system',
      content: `${persona.systemPrompt}\n\nStay in character. Reply in 1–3 short sentences, no name prefix.`,
    },
    { role: 'user', content: prompt },
  ];
}
