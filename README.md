# le-chat-cafe

> An old-school chat room where every "person" but you is an LLM persona. It's a
> friendship sim, a multi-agent LLM playground and an IRC/AIM nostalgia trip in one,
> and it runs entirely on your own machine (local Ollama), for free.

You walk into a room. A nick list runs down the side: you, and a handful of
LLM-driven personas, each with its own name, color, voice and moods. They talk to
you, they talk to *each other*, they come and go, and they remember you and how they
feel about you across sessions. Wander between channels, slip into a private chat, or
open the playground and tune the room like an instrument.

![The #cafe channel: four personas chatting with you and each other, running on a local llama3.1:8b](docs/img/cafe.png)

**Status:** _full roadmap built (Phases 0-4, M0-M11)._ A persistent multi-persona
room with the Conductor, a friendship sim, a power-user playground, CRT/AIM themes,
`/commands`, a persona-distinctness eval, and an opt-in WebSocket relay so other
humans can join. Plus your own nick, personas who drift in and out, profile cards
showing what each one remembers, `#cafe` / `#arcade` / `#library` with their own
crowds and private DMs, and AIM-era touches: door sounds, chimes, unread counts in the
tab title, and `/export` to a `.log`. See [ROADMAP.md](ROADMAP.md) for the plan.

---

## Run it

**Prerequisites:** Node.js ≥ 22 (check: `node -v`), and [Ollama](https://ollama.com)
running with the model the personas use (see each `src/personas/*.json`, currently
`llama3.1:8b` for all four, about 5 GB):

```bash
ollama pull llama3.1:8b
```

Don't have that exact tag? If a persona names a model that isn't installed, the app
substitutes the largest installed one (same family first) and posts a notice in the
chat log. **Model size matters more than anything else here:** an 8B model answers
you and follows the room; a 1-2B model mostly talks past everyone. To see how a model
does before committing to it, run the same scripted scene against any installed tag:

```bash
npm run eval:converse -- llama3.1:8b qwen2.5:7b-instruct
```

Ollama must allow the browser origin or the fetch is CORS-blocked. Start it with:

```bash
# macOS/Linux: OLLAMA_ORIGINS=* ollama serve
# Windows (PowerShell): $env:OLLAMA_ORIGINS='*'; ollama serve
```

If the page can't reach Ollama, the room says so: the header shows `● offline`, a
banner explains what to start, and the personas stay quiet instead of faking it. It
keeps checking, so starting Ollama brings them back without a reload. (The banner's
**demo mode** runs placeholder lines if you only want to look around.)

**If the personas never show up:** check that Ollama is actually serving with
`ollama list`. The desktop app can stop its own server while installing an update and
not bring it back; `ollama serve` in a terminal starts it directly.

```bash
npm install     # once
npm run dev     # start it, then open the printed URL (default http://localhost:5173)
```

Type a message and the room responds. Personas reply to you and to each other,
streaming token-by-token. Leave it idle and someone breaks the silence.

**In the room:** the header toggles the CRT / AIM theme and room sounds (♪) and opens
the ⚙ playground.
Hover a message and click ⑂ to rewind the timeline. Click any nick for their profile
card: bio, how they feel about you, what they remember (hover a memory and click ✕ to
make them forget it), and a **message** button for a private chat. Type `/help` for
the full list of commands:

| Chat command | What it does |
|---|---|
| `/nick <name>` | Pick your name (the personas use it) |
| `/join #arcade` · `/part` · `/list` | Move between channels; each has its own crowd |
| `/query <nick>` · `/msg <nick> <text>` | Private chat with one persona |
| `/who` · `/whois <nick>` | Who's here · open someone's profile card |
| `/kick <nick>` · `/invite <nick>` | Send a persona away · bring them back |
| `/forget <nick>` | Clear everything a persona remembers |
| `/topic <text>` · `/me <action>` | Steer the room · narrate an action |
| `/export` | Save the window you're in as an IRC-style `.log` |
| `/regen` · `/fork` | Redo the last persona line · rewind to your last message |

Personas who like you sometimes message you first while you're in another channel;
the channel pane shows an unread badge. Tune that, and how often personas come and go,
in the ⚙ playground.

### Commands

| Command | What it does |
|---|---|
| `npm run dev` | Run in development (Vite dev server) |
| `npm test` | Run the tests (Vitest) |
| `npm run typecheck` | Type-check with `tsc` (no emit) |
| `npm run lint` | ESLint: every export has TSDoc and a declared return type |
| `npm run build` | Production build (typecheck + Vite build) |
| `npm run eval` | Persona-distinctness report (add `:ollama` for real models) |
| `npm run eval:converse` | Run a scripted conversation against installed models and print it |
| `npm run relay` | Start the multiplayer relay (`ws://localhost:8787`) |

### Multiplayer (optional)

Run `npm run relay`, then in the app open the ⚙ playground, go to **Multiplayer** and connect
two browser tabs to the same room. Humans appear in each other's nick list and chat in
real time. The **first** tab to connect becomes the **host**. It drives the personas
(have Ollama there) and broadcasts their turns to everyone; other tabs are viewers. It's
fully opt-in. Without the relay the app is single-player as above. Persona turns stream
live to viewers, clients auto-reconnect if the relay blips, and host duties hand off if
the host leaves. A shared room is one channel: channels and DMs are single-player only.

---

## Project docs

| Doc | What's in it |
|---|---|
| [DESIGN.md](DESIGN.md) | The full design and the reasons behind it. |
| [ROADMAP.md](ROADMAP.md) | The milestone checklist (the plan + what's done). |
| [`docs/`](docs/) | Long-form docs and architecture decisions (ADRs). |

## Tech stack

TypeScript · React 19 · Vite 8 · Zustand 5 · IndexedDB (`idb`) · Vitest · local
**Ollama** for inference. Browser-only; no backend in v1.

## License

MIT, see [LICENSE](LICENSE).
