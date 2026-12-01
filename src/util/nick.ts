// Your display name (DESIGN §12.1). Pure validation so the command handler stays thin.

import type { Persona } from '../core/types';

const NICK_RE = /^[A-Za-z0-9_-]{1,20}$/;
/** Words that already mean something to the app or the prompts. */
const RESERVED = new Set(['user', 'system', 'you', 'me', 'host']);

/** The outcome of checking a nick: the nick, or why it was refused. */
export type NickResult = { ok: true; nick: string } | { ok: false; reason: string };

/**
 * Checks a nick you asked for against the rules and the personas' names.
 *
 * It must be 1 to 20 letters, digits, `_` or `-`, not a reserved word, and not a
 * persona's name or alias.
 *
 * @param raw - What you typed.
 * @param personas - Every persona.
 * @returns The trimmed nick, or why it was refused.
 */
export function validateNick(raw: string, personas: Persona[]): NickResult {
  const nick = raw.trim();
  if (!NICK_RE.test(nick)) return { ok: false, reason: 'use 1–20 letters, digits, _ or -' };
  const lower = nick.toLowerCase();
  if (RESERVED.has(lower)) return { ok: false, reason: `"${nick}" is reserved` };
  const clash = personas.find(
    (p) =>
      p.id.toLowerCase() === lower ||
      p.name.toLowerCase() === lower ||
      (p.aliases ?? []).some((a) => a.toLowerCase() === lower),
  );
  if (clash) return { ok: false, reason: `${clash.name} already goes by that` };
  return { ok: true, nick };
}
