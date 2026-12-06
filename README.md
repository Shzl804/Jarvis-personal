# JARVIS — Personal AI Assistant

JARVIS is a full-stack, voice-enabled, tool-using personal AI assistant built with React, TypeScript, Express, and SQLite. Centered around an audio-reactive holographic HUD, JARVIS supports bilingual English and Urdu voice conversations, persistent cross-session semantic memory, isolated conversation sessions, multi-step autonomous tool execution with confirmation gates, and a centralized multi-provider LLM router.

---

## Key Features

- **Centralized Multi-Provider LLM Router**:
  - **Active Default**: Groq (`openai/gpt-oss-120b` via `https://api.groq.com/openai/v1`) when `GROQ_API_KEY` is configured, or Google Gemini (`gemini-4-hydrogen`) out of the box.
  - **Supported Providers**: Groq, Google Gemini (`@google/genai`), OpenAI, OpenRouter, xAI Grok, Together AI, Ollama (local), and any OpenAI-compatible endpoint.
  - **Live Discovery & Testing**: Switch providers and models directly in the **Command HUD** header or **Settings & Privacy**, fetch live model lists (`/api/providers/models`), and verify connectivity (`/api/providers/test`).
  - Supports SSE token streaming, exponential-backoff retries, and rate-limit handling.
- **Voice Interaction System (English & Urdu)**:
  - **Modes**: `Text`, `Voice` (continuous listening + auto-speak), and `Hands-Free` (`"Hey JARVIS"` wake-word activation).
  - **Speech-to-Text & Synthesis**: Browser Web Speech API (`SpeechRecognition` + `SpeechSynthesis`), Web Audio API `AnalyserNode` amplitude reactivity, adjustable speech rate, voice selection, barge-in speech interruption, and optional custom STT/TTS server endpoint proxies (`/api/voice/stt`, `/api/voice/tts` for Whisper/Piper).
- **Holographic Command HUD**:
  - Audio-reactive Canvas circular core visualizing `Standby`, `Listening`, `Processing`, `Speaking`, `Executing Tools`, and `Error` states.
  - Real-time tool execution traces and human-in-the-loop **Approval Cards** for mutating or sensitive actions.
- **Persistent Memory System**:
  - **Short-Term Memory**: Isolated per-session conversation history.
  - **Long-Term Semantic Memory**: Stored in SQLite (`data/jarvis.db`) with `gemini-embedding-2` embeddings and local hashed n-gram cosine similarity fallback.
  - **Memory Dashboard**: Search, filter by category, add, edit, delete, clear all (with confirmation), and toggle automatic memory extraction. Passwords, API keys, and private keys are blocked from memory storage.
- **Session Management**:
  - Create, auto-save, rename, pin, archive, search, delete, and export conversations as **Markdown (`.md`)**, **Plain Text (`.txt`)**, or **JSON (`.json`)**.
- **29-Tool Autonomous Agent**:
  - **System & Developer**: Current date/time, OS/CPU/RAM/disk metrics, workspace code analysis, and confirmation-gated allowlisted diagnostic commands.
  - **Sandboxed File Tools**: Read (`.txt`, `.md`, `.json`, `.pdf`, `.docx`, code files), write, search, and confirmation-gated delete strictly confined to `jarvis_workspace/`.
  - **Productivity**: Persistent Notes, Tasks, and Reminders synced between chat tools and the **Tasks & Notes** workspace.
  - **Web & Integrations**: DuckDuckGo search, SSRF-safe webpage extraction (`cheerio`), live weather (free Open-Meteo API), live tech headlines (free Hacker News API), `mathjs` expression & unit calculator, date calculator, and transparent credential status for Calendar/Gmail/YouTube.
- **Privacy & Security Controls**:
  - Master microphone kill-switch, auto-memory toggle, per-category tool permission toggles, and execution audit log viewer/cleaner.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Backend**: Node.js, Express, `tsx`, Vite middleware
- **Database**: SQLite via `better-sqlite3` (WAL mode, parameterized prepared statements)
- **AI & Parsing**: `@google/genai`, OpenAI-compatible SSE client, `mathjs`, `cheerio`, `mammoth`, `pdf-parse`

---

## Project Architecture

- `server.ts` — Express server on port `3000`, REST/SSE APIs, custom voice proxies, and Vite middleware
- `server/config/llmConfig.ts` — Centralized provider catalog and server-side environment key resolution
- `server/ai/llmRouter.ts` — Unified streaming adapter for Gemini and OpenAI-compatible endpoints
- `server/agent/agentEngine.ts` — Multi-step autonomous reasoning loop and confirmation gate state machine
- `server/tools/toolRegistry.ts` — Modular tool definitions, sandbox confinement, SSRF protection, and execution handlers
- `server/memory/memoryManager.ts` — Semantic vector recall, automatic extraction, and credential redaction
- `server/db/database.ts` — SQLite schema and data access layer
- `shared/types.ts` — Shared TypeScript interfaces across client and server
- `src/` — Holographic HUD (`CommandHud.tsx`, `VoiceOrb.tsx`), `Sidebar.tsx`, `SessionsView.tsx`, `MemoryView.tsx`, `ToolsView.tsx`, `ProductivityView.tsx`, `SettingsView.tsx`, and `useVoiceEngine.ts`

---

## Setup & Running Locally

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` (or configure secrets in your hosting environment). Never expose API keys in frontend code.

```env
# Primary / Optional LLM Provider Keys (server-side only)
GROQ_API_KEY=
GEMINI_API_KEY=
OPENAI_API_KEY=
OPENROUTER_API_KEY=
XAI_API_KEY=
TOGETHER_API_KEY=
CUSTOM_LLM_API_KEY=

# Optional Custom STT / TTS Gateway Keys
CUSTOM_STT_API_KEY=
CUSTOM_TTS_API_KEY=
```

### 3. Run Development Server

```bash
npm run dev
```

The app runs on `http://localhost:3000`.

### 4. Type Check & Production Build

```bash
npm run lint
npm run build
npm start
```

---

## Free vs. API-Key Capability Breakdown

| Capability | Cost / Tier | Requirements |
| --- | --- | --- |
| SQLite Sessions, Notes, Tasks, Reminders | 100% Free | Local server storage (`data/jarvis.db`) |
| Workspace File, Math, Date & System Tools | 100% Free | Local server execution inside `jarvis_workspace/` |
| Browser Web Speech STT & TTS (EN / UR) | 100% Free | Chromium/Edge browser (`SpeechRecognition` requires internet) |
| Live Weather (Open-Meteo) & Tech News (HN) | Free · No Key | Internet access |
| Ollama Local Models / Custom Whisper & Piper | 100% Free | User-hosted local endpoint |
| Groq / Gemini / OpenAI / OpenRouter / xAI / Together | API Key / Quota | Server-side secret configured in `.env` / Secrets |

---

## Security & Runtime Boundaries

- **Server-Only Secrets**: All LLM and custom STT/TTS keys remain strictly in server-side `process.env`.
- **Workspace Confinement**: File operations validate canonical paths with `path.resolve` + `path.sep` checks inside `jarvis_workspace/`.
- **SSRF Guard**: Web retrieval restricts protocols to `http:` / `https:` and blocks loopback, private LAN, and cloud metadata addresses.
- **Human-in-the-Loop Confirmation**: File deletions, note/task/memory deletions, and allowlisted diagnostic commands require explicit user approval in the UI before executing.
- **External Workspace Integrations**: Google Calendar, Gmail, and YouTube Data API integrations require external OAuth/API credentials and report their status transparently via `get_integration_status`.
