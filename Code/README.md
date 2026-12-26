# Vivex — AI Viva Examiner

A student-focused viva (code-defense) trainer. The student drops a project
folder; the app reads the code and an AI agent cross-questions them like an
examiner: it asks in English or Roman Urdu, speaks the questions aloud, takes
answers by voice or text, and grades against the real code.

Product spec: `VivaForge — Product Requirements & Architecture Specification.pdf`
(attached to the chat).

## Run it

```sh
bun install
bun run dev        # http://localhost:5173 (Vite + the Worker in workerd)
bun run build      # dist/client (assets) + dist/saas_landing/index.js (Worker)
bun run typecheck
```

## Setup guide (in the app)

On first start Vivex shows a short setup walkthrough (animated video-style
guide) that explains how to get a free Gemini API key from Google AI Studio.
The student can paste the key there; it is stored on that device only and sent
to the Worker in the `x-gemini-key` header. "Don't show this again" hides the
guide on later visits; "Skip for now" keeps it for next time. The guide can be
reopened from the top bar pill, the launchpad link or the footer.

Server option: set `GEMINI_API_KEY` in the Worker environment (Sites →
Secrets, preview and production). The Worker key takes priority; without any
key `/api/examiner` returns 503 and the app uses the local fallback.

## Windows desktop app (.exe)

The ready-to-run Windows build is `Vivex-0.1.0.exe` (64-bit, about 5.8 MB).
It is a Tauri v2 app: Rust backend (`src-tauri/`) and the same React +
TypeScript + Tailwind frontend (`dist/client` is embedded in the exe).

- Double-click it. Windows 10/11 with the WebView2 runtime (Edge) is needed;
Windows 11 already has it.
- The Rust backend (`src-tauri/src/main.rs`) runs the same examiner prompts,
JSON checks and Gemini call as the Cloudflare Worker. The setup guide works
the same way: paste a personal Gemini key (stored on this PC), paste a Groq
key (`gsk_…`), or set `GEMINI_API_KEY` / `GROQ_API_KEY` in the machine
environment. Gemini models are picked from the key's live model list, so a
retired model name (like `gemini-2.5-flash`) never breaks the app.
- `src/lib/native.ts` calls the Rust commands (`examiner`, `health`, `tts`,
`transcribe`) inside the desktop app. On the website the same calls use
`fetch('/api/...')`.
- **Desktop voice uses Gemini (Google voice).** WebView2 has no Google
voices and its browser speech recognition fails, so the desktop app asks
Gemini for speech (TTS model from the key's model list, male voice Iapetus,
with Charon and Puck as fallbacks) and for
answer transcription, using the connected personal key. With a Groq key,
transcription uses Groq Whisper and speech uses the best Windows voice.
If a call fails, spoken questions fall back to the best Windows voice.
- **Key check.** `health` checks a personal key with a free Google model
model-list lookup (no tokens), so "Cloud examiner connected" is shown only when
the provider accepts the key. A saved key that fails is shown as "Key saved, not accepted" with the
reason, and the start toast says why the cloud did not answer.
- The microphone permission is allowed for the app's own window, and autoplay
is enabled so question audio plays without an extra click.
- No internet or no key → the local fallback engine works as on the website.
- Desktop files (no version in the name): `Vivex.exe` (the app), `Vivex Setup.exe`
(the installer) and `Vivex.zip` (both files). The installer is a normal wizard:
Welcome, install folder (default `%LOCALAPPDATA%\Programs\Vivex`), install, then
a finish page with "Run Vivex" and "Create a desktop shortcut". It installs per
user, so there is no administrator (UAC) prompt, and it adds Start Menu
shortcuts and an entry in Settings > Apps. Rebuild it with
`cd installer && makensis Vivex-Setup.nsi` (NSIS 3).
- Not code-signed. Windows SmartScreen shows "Windows protected your PC" only
for an unsigned exe that carries the internet mark and has no reputation yet.
Click More info → Run anyway, or code-sign `Vivex.exe` and `Vivex Setup.exe` to
remove the warning. A file copied from a USB drive or built on the same PC has
no internet mark, so Windows does not ask.

Rebuild the exe (on Windows with Rust, or cross-compile with `cargo-xwin`):

```sh
bun install
bun run build                          # writes dist/client
cd src-tauri
cargo build --release                  # Windows host: target/release/vivex.exe
# or from Linux: cargo xwin build --release --target x86_64-pc-windows-msvc
```

The earlier Electron wrapper (`desktop/`) is kept as a fallback; it is much
larger (about 110 MB) and is not needed now.

## What the app does

- **Cloud agent for every level.** The Worker (`POST /api/examiner`) sends the
  number-lined project code to Gemini, which reads the code itself and plans
  the session, grades each answer and rules on challenges.
- **Voice agent.** Questions and feedback are read aloud in the selected
  language. The browser uses Google/Edge voices when present (Google voices
  first); the Windows desktop app uses Gemini's Google voice. A mic button
dictates the answer: Web Speech on the website, Gemini transcription of the
  recorded answer in the desktop app. Typing always works.
- **Language toggle.** `English` or `Bilingual` (Roman Urdu + English).
  Bilingual is the default for new users; a saved choice is kept. In
  Bilingual mode the agent writes and speaks its probes in Roman Urdu mixed
  with English technical terms, and understands mixed answers.
- **Track: Course Project or FYP.** An FYP raises every level by one notch:
  FYP Easy is about as hard as a project's Medium; FYP Medium and Hard add
  tougher traps and harder twists.
- **Levels.** Easy = basic line questions. Medium = flow, complexity and
  simple single-line code twists. Hard = tough edge-case and security traps,
  with subtle harder twists. Offline, Hard locks and Easy/Medium fall back to
  the local engine.
- **Live Code Twist (Medium and Hard).** A toggle in the code pane. Twist
  questions show the patched line in a preview copy of the file (the student's
  file is never edited), with a Before/After live twist card and a
  restore/apply button.
- **Examiner agent panel.** Logo orb with waveform, the probe card, answer
  box with mic, verdict with four sub-scores (code grounding, technical logic,
  edge cases, clarity), covered/missed points, model answer, and "Challenge
  this verdict". If the student argues, the agent re-checks the code and keeps
  the score unless the facts changed. Examiner strictness (no flattery, no
  buttering, facts first) lives only in the model's system instructions.
- **3-pane workspace.** Codebase heatmap with per-file status and viva
  readiness, syntax-coloured code view, examiner agent panel. Survival sheet
  with weak ideas, copy and `.md` download.
- **Local fallback.** When no key or no network, pattern-based questions (FYP
  also shifts one level up) and keyword grading; the UI marks it as local.

Still open: Rust AST engine (the desktop Rust backend currently mirrors the
worker's examiner logic), real recorded setup video (the in-app walkthrough
is animated in React).

Note: folder scanning, risk signals and fallback question detection are a
browser-side pattern pass. The Rust AST engine replaces them in the desktop
build.

## Layout

- `src/screens/Launchpad.tsx` — Screen 1: hero, track and level selectors, dropzone, insights, start bar.
- `src/screens/Session.tsx` — Screen 2: heatmap, code + live twist, examiner agent with voice, challenges, survival sheet.
- `src/components/Onboarding.tsx` — first-start setup guide: animated walkthrough video + API key connect.
- `src/components/AgentOrb.tsx`, `Logo.tsx` — Vivex mark and the speaking agent orb.
- `src/components/*` — WindowBar, LangToggle, Dropzone, Insights, CodeView, SurvivalSheet, Button, Toaster, Backdrop.
- `src/lib/files.ts` — folder reading and project analysis.
- `src/lib/detect.ts` — line-level construct detection per language (local fallback).
- `src/lib/engine.ts` — cloud planning, local fallback questions, grading, challenges and summary.
- `src/lib/examiner.ts` — cloud examiner client helpers (`plan`, `grade`, `challenge`).
- `src/lib/voice.ts` — speech synthesis (browser + desktop Gemini voice), speech recognition / desktop recording hook and voice picker.
- `src/lib/key.ts` — personal Gemini key storage (device only).
- `src/lib/usePrefs.ts` — theme, language, cloud status, online status, toasts.
- `src/styles.css` — design tokens and utilities.
- `src/worker/index.ts` — Cloudflare Worker (`/api/health`, `/api/examiner`); deploy target in `deploy.json`.
- `src-tauri/src/main.rs` — Rust backend for the Windows app: Gemini examiner (`plan`, `grade`, `challenge`), `health`, `tts` and `transcribe` commands.
- `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/icons/` — Tauri v2 config, window, icon and packaging.
- `src-tauri/src/main.rs` commands: `examiner`, `health` (live key check), `tts` (Gemini voice), `transcribe` (voice answers).
- `src/lib/native.ts` — desktop bridge: calls the Rust commands in the Tauri app, `fetch` on the website.
- `desktop/main.ts`, `desktop/package.json`, `desktop/assets/icon.ico` — earlier Electron shell, kept as fallback.
