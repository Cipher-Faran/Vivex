# Vivex architecture

Vivex uses a shared React/TypeScript UI with two backend paths. The web version calls a Hono application running as a Cloudflare Worker. The Windows version uses Tauri commands implemented in Rust.

| Component | Responsibility | Source |
| --- | --- | --- |
| Launchpad | Folder selection, track and difficulty settings | `Code/src/screens/Launchpad.tsx` |
| Session | Code view, examiner, answers, challenges and revision sheet | `Code/src/screens/Session.tsx` |
| File scanning | Supported extensions, limits and ignored folders | `Code/src/lib/files.ts` |
| Detection and fallback | Pattern detection and local question/feedback logic | `Code/src/lib/detect.ts`, `engine.ts` |
| Cloud client | Plans, grades and verdict challenges | `Code/src/lib/examiner.ts` |
| Native bridge | Routes desktop calls to Rust commands | `Code/src/lib/native.ts` |
| Web backend | Input checks, health checks and provider requests | `Code/src/worker/index.ts` |
| Desktop backend | Examiner, health, speech and transcription commands | `Code/src-tauri/src/main.rs` |
| Speech | Browser voice controls and desktop service fallbacks | `Code/src/lib/voice.ts`, `Code/src-tauri/src/edge_voice.rs` |
| Key storage | Two local storage slots for Gemini and Groq keys | `Code/src/lib/key.ts` |

## Session data flow

The user selects files, which the frontend filters and analyzes. The engine constructs numbered code context for cloud question planning, or uses the local pattern engine if cloud access is unavailable. Answers are sent for grading and can be challenged. The session UI assembles revision notes from the results.

Live Code Twist changes the displayed preview. It does not write changes into the user's selected source files. The app does not execute or compile that project.

## Web API

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Reports configured examiner access; personal keys are checked with the provider |
| `POST /api/examiner` | Handles `plan`, `grade` and `challenge` modes |
| `POST /api/subscribe` | Validates and acknowledges an address; currently does not persist a subscription |

Cloud tests mock provider responses; they do not prove live provider availability. Web and desktop backend implementations are separate and should be checked for parity when changed.

## Current boundaries

Source scanning and fallback detection are pattern-based. A Rust AST parser is not implemented. The setup walkthrough is animated UI, not a recorded video. The legacy Electron wrapper is separate from the maintained Tauri build.
