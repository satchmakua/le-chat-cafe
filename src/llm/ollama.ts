// The Ollama adapter for the LLMProvider port (DESIGN §6.5): streamed chat and one-shot
// generation over Ollama's local HTTP API.

import type { ChatChunk, ChatRequest, GenerateRequest, LLMProvider } from './provider';

/** Where to reach Ollama. */
export interface OllamaOptions {
  /** Defaults to Ollama's local default. */
  baseUrl?: string;
}

/**
 * Abort a stream that produces nothing for this long — a wedged socket (laptop
 * sleep, half-open TCP) would otherwise hold a Conductor slot forever. Generous
 * enough to survive a cold model load.
 */
const STALL_MS = 120_000;

/**
 * Real local-LLM provider. Talks straight to the Ollama HTTP API from the
 * browser. NOTE (DESIGN §9): browser → localhost:11434 is CORS-blocked unless
 * Ollama is started with OLLAMA_ORIGINS allowing the dev origin.
 *
 * The chat endpoint streams NDJSON (one JSON object per line); we parse line by
 * line and yield content tokens. Structured output (`generate` with `format`)
 * is one-shot only and must not be combined with streaming (DESIGN §6.4).
 */
export class OllamaProvider implements LLMProvider {
  private readonly baseUrl: string;

  /**
   * Creates a provider for an Ollama server.
   *
   * @param opts - The server's base URL; defaults to `http://localhost:11434`.
   */
  constructor(opts: OllamaOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? 'http://localhost:11434').replace(/\/$/, '');
  }

  /**
   * Streams a chat reply from Ollama, token by token; a stream that goes quiet for two
   * minutes is aborted.
   *
   * @param req - The model, the turns and the sampling options.
   * @yields Each content token as it arrives, then a done frame.
   * @throws Error if Ollama answers with an error status or no body.
   */
  async *chat(req: ChatRequest): AsyncIterable<ChatChunk> {
    const controller = new AbortController();
    let watchdog = setTimeout(() => controller.abort(), STALL_MS);
    const bump = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => controller.abort(), STALL_MS);
    };

    try {
      const res = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: req.model,
          messages: req.messages,
          stream: true,
          options: req.options,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(
          `Ollama chat failed (${res.status} ${res.statusText}). Is Ollama running, ` +
            `the model pulled, and OLLAMA_ORIGINS set for the browser origin?`,
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      for (;;) {
        const { value, done } = await reader.read();
        bump();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;

          const frame = JSON.parse(line) as { message?: { content?: string }; done?: boolean };
          const token = frame.message?.content ?? '';
          if (token) yield { token, done: false };
          if (frame.done) {
            yield { token: '', done: true };
            return;
          }
        }
      }
      yield { token: '', done: true };
    } finally {
      clearTimeout(watchdog);
    }
  }

  /**
   * Runs a one-shot, non-streamed generation.
   *
   * @param req - The model, the prompt, and an optional JSON schema for structured
   *   output.
   * @returns The response text; empty if Ollama sent none.
   * @throws Error if Ollama answers with an error status.
   */
  async generate(req: GenerateRequest): Promise<string> {
    const res = await fetch(`${this.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: req.model,
        prompt: req.prompt,
        stream: false,
        format: req.format,
      }),
    });
    if (!res.ok) {
      throw new Error(`Ollama generate failed (${res.status} ${res.statusText}).`);
    }
    const data = (await res.json()) as { response?: string };
    return data.response ?? '';
  }
}
