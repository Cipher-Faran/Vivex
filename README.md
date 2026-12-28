<div align="center">
  <img src="Code/public/vivex-icon.svg" alt="Vivex AI viva simulator and code-defense trainer icon" width="88" height="88" />

  <h1>Vivex — AI Viva Simulator & Code-Defense Trainer</h1>

  <p><strong>An offline-capable oral exam and FYP defense trainer for Computer Science and Software Engineering students.</strong></p>

  <p>Practice defending your real source code in <strong>English or Roman Urdu</strong> with a local static code analyzer, <strong>Gemini-to-Groq automatic failover</strong>, and free <strong>Microsoft Edge Neural TTS (<code>ur-PK-AsadNeural</code>)</strong> — built with <strong>React 19, TypeScript, Cloudflare Workers (Hono), and Tauri v2 + Rust</strong>.</p>

  <p>
    <a href="https://github.com/Cipher-Faran/Vivex/releases/latest"><img src="https://img.shields.io/github/v/release/Cipher-Faran/Vivex?style=flat-square&logo=github&label=release" alt="Latest Release" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA043?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%20x64%20%7C%20Web-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Platform Windows x64 and Web" />
    <img src="https://img.shields.io/badge/built%20with-Tauri%20v2%20%2B%20Rust-24C8D8?style=flat-square&logo=tauri&logoColor=white" alt="Built with Tauri v2 and Rust" />
    <img src="https://img.shields.io/github/repo-size/Cipher-Faran/Vivex?style=flat-square&label=repo%20size" alt="Repository Size" />
  </p>

  <p>
    <a href="https://github.com/Cipher-Faran/Vivex/releases/download/v1.0.0/Vivex.Setup.exe"><strong>Download Setup (.exe)</strong></a> ·
    <a href="https://github.com/Cipher-Faran/Vivex/releases/download/v1.0.0/Vivex.exe"><strong>Portable (.exe)</strong></a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#feature-matrix">Feature Matrix</a> ·
    <a href="#frequently-asked-questions">FAQ</a> ·
    <a href="docs/DEVELOPMENT.md">Build Guide</a>
  </p>
</div>

---

## Why Vivex?

University course-project vivas and Final Year Project (FYP) defenses test whether you actually understand your own code—not just memorized definitions. **Vivex** reads your project folder locally, asks code-specific questions about lines, functions, control flow, and edge cases, listens to typed or spoken answers in **English or Roman Urdu**, gives structured feedback with missed points and a model answer, lets you challenge verdicts, and exports a Markdown revision sheet.

> **Vivex kis liye hai?** Apne project ya FYP ka source-code folder select karein, English ya Roman Urdu mein viva practice karein (`ur-PK-AsadNeural` neural voice ke saath), aur apne jawab par feedback aur revision sheet hasil karein.

---

## Direct Downloads (Windows x64)

Download prebuilt binaries from the **[v1.0.0 GitHub Release](https://github.com/Cipher-Faran/Vivex/releases/tag/v1.0.0)** or directly from the repository:

| Distribution | Repo File | Size | Best For |
| :--- | :--- | :---: | :--- |
| **Setup Installer** | [`Setup/Vivex Setup.exe`](Setup/Vivex%20Setup.exe) | 2.71 MB | Standard Windows installation with Start Menu shortcut |
| **Portable App** | [`Portable/Vivex.exe`](Portable/Vivex.exe) | 5.64 MB | Run directly from a USB drive or folder without installing |
| **Combined Bundle** | [`Portable/Vivex.zip`](Portable/Vivex.zip) | 5.05 MB | Archive containing both `Vivex.exe` and `Vivex Setup.exe` |

Requires **Windows 10/11 (x64)** and **Microsoft Edge WebView2**. Verify integrity against [`checksums.sha256`](checksums.sha256) and [`docs/DISTRIBUTIONS.md`](docs/DISTRIBUTIONS.md). Binaries are currently unsigned.

---

## Architecture

Vivex shares one **React 19 + TypeScript + Tailwind CSS v4** frontend across a **Cloudflare Worker (Hono)** web backend and a **Tauri v2 + Rust** native desktop backend:

```mermaid
flowchart LR
    Code["Project Folder\n(Local Source Files)"] --> Scanner["Local Static Scanner\n& Pattern Engine"]
    Scanner --> Context["Numbered Code Context\n(Read-Only Preview)"]
    Context --> Engine{"Dual-Output Examiner Engine"}
    Engine -->|"Online (BYOK / Server Key)"| Cloud["Gemini API\n(auto-failover to Groq)"]
    Engine -->|"Offline / No Key"| Local["Local Fallback Engine\n(Easy & Medium Modes)"]
    Cloud --> Feedback["Score, Missed Points,\nModel Answer & Challenge"]
    Local --> Feedback
    Feedback --> TTS["Microsoft Edge Neural TTS\n(ur-PK-AsadNeural via WSS)"]
    TTS --> VoiceFallback["Fallback: Gemini TTS\n/ Device Voice"]
```

```text
[Code Input] ──► [Local Pattern/Static Scanner] ──► [Gemini ⇄ Groq Dual-Output Engine]
                                                        │ (offline fallback: Easy/Medium)
                                                        ▼
                                                 [Feedback & Live Code Twist Preview]
                                                        │
                                                        ▼
                                                 [Edge-TTS: ur-PK-AsadNeural (WSS)]
                                                        └──► [Gemini / Device Voice Fallback]
```

> **Implementation note:** Source scanning and offline fallback currently use a **pattern-based static analyzer** in `Code/src/lib/detect.ts` and `Code/src/lib/engine.ts` rather than a full Rust AST parser (see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for current boundaries). Vivex never edits, compiles, or executes your project files.

### Repository Layout

| Directory | Contents |
| :--- | :--- |
| `Code/src/` | React 19 UI (`Launchpad`, `Session`), file scanner, pattern engine, cloud client, and Hono Cloudflare Worker |
| `Code/src-tauri/src/` | Rust / Tauri v2 Windows backend (`main.rs`) and WebSocket Edge-TTS client (`edge_voice.rs`) |
| `Code/tests/` | Bun unit tests for API validation and cloud failover flows |
| `Code/installer/` | Custom NSIS installer script |
| `Code/desktop/` | Legacy Electron wrapper (not the primary maintained build) |
| `Portable/` & `Setup/` | Ready-to-run Windows x64 distributions |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [Development](docs/DEVELOPMENT.md), [FAQ](docs/FAQ.md), [Distributions](docs/DISTRIBUTIONS.md), [Verification](docs/VERIFICATION.md), and [Roadmap](docs/ROADMAP.md) |

---

## Feature Matrix

| Feature / Mode | Offline Local Mode | Cloud Mode (Gemini / Groq) | Portable `.exe` | Setup Installer |
| :--- | :---: | :---: | :---: | :---: |
| **Course Project & FYP Tracks** | Yes | Yes | Yes | Yes |
| **Easy & Medium Difficulty** | Yes (pattern-based) | Yes | Yes | Yes |
| **Hard Difficulty (deep reasoning)** | No (requires cloud) | Yes | Yes | Yes |
| **Bilingual Roman Urdu + English** | Yes | Yes | Yes | Yes |
| **Microsoft Edge Neural TTS (`ur-PK-AsadNeural`)** | Needs internet (no key) | Yes (free, no key) | Yes | Yes |
| **Live Code Twist Preview (non-destructive)** | Yes | Yes | Yes | Yes |
| **Verdict Challenge / Re-evaluation** | Limited | Yes | Yes | Yes |
| **Markdown Revision Sheet Export** | Yes | Yes | Yes | Yes |
| **Start Menu Shortcut / Uninstall Entry** | N/A | N/A | No | Yes |
| **Zero-Install / USB Ready** | N/A | N/A | Yes | No |

### Supported Programming Languages

Python (`.py`) · C / C++ & headers (`.c`, `.cpp`, `.h`, `.hpp`) · 8086 Assembly (`.asm`, MASM/TASM-style) · Rust (`.rs`) · JavaScript / TypeScript (`JSX`/`TSX`) · Java (`.java`) · HTML (`.html`) · PHP (`.php`) · SQL (`.sql`).

---

## Build & Run from Source

### Web App (Vite + Cloudflare Worker)

Prerequisites: [Bun](https://bun.sh/docs/installation) and **Node.js 22.12+** (or Node 24 LTS).

```sh
git clone https://github.com/Cipher-Faran/Vivex.git
cd Vivex/Code
bun install --frozen-lockfile
bun run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

```sh
# Quality checks
bun run typecheck
bun test tests
bun run build
```

For Tauri v2 desktop builds and optional Worker environment variables, see [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

---

## Frequently Asked Questions

### Will Vivex run smoothly on a low-end PC or student laptop?
Yes. The Windows desktop build uses **Tauri v2 and Rust** with the system **Microsoft Edge WebView2** runtime rather than bundling Chromium, so the portable executable is only **5.64 MB** and the installer is **2.71 MB**. All heavy AI inference happens via optional cloud APIs (Gemini/Groq), keeping local CPU and RAM usage minimal.

### Does Vivex work offline without an API key?
Yes, with limits. **Easy** and **Medium** practice runs locally using pattern-based code analysis and keyword feedback with no API key or internet connection. **Hard** difficulty, deep cloud grading, verdict challenges, cloud transcription, and network neural voices require internet access and a Gemini or Groq key.

### Which languages and voice options are supported?
Vivex reads **Python, C/C++, 8086 Assembly, Rust, JavaScript/TypeScript (JSX/TSX), Java, HTML, PHP, and SQL**. You can practice in **English** or **bilingual Roman Urdu**. On the Windows desktop app, `edge_voice.rs` streams Microsoft Edge's free **`ur-PK-AsadNeural`** neural voice over WebSocket (`audio-24khz-48kbitrate-mono-mp3`) so Roman Urdu words sound natural, with Gemini and device-voice fallbacks.

### Is my source code or API key kept private?
Project folder scanning starts locally on your machine, and Vivex never modifies or runs your code. In cloud mode, only the selected code context, questions, and answers are sent to your configured Gemini or Groq provider. Personal API keys entered in the UI are stored in local browser/WebView storage (not encrypted at rest), so avoid entering private keys on shared machines. See [`SECURITY.md`](SECURITY.md).

### Are Vivex scores official university grades?
No. All scores, missed points, and model answers are practice feedback generated for exam preparation and can occasionally be inaccurate. Always verify technical details against your actual code and course material.

More Q&A: [`docs/FAQ.md`](docs/FAQ.md).

---

## Status, Contributing & License

- **Version:** `0.1.0` / Release `v1.0.0` — see [`CHANGELOG.md`](CHANGELOG.md), [`docs/VERIFICATION.md`](docs/VERIFICATION.md), and [`docs/ROADMAP.md`](docs/ROADMAP.md).
- **Contributing:** Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before submitting a pull request.
- **License:** [MIT License](LICENSE). Third-party dependencies and external AI/speech providers retain their own terms.

---

## More Open-Source Tools by Cipher-Faran

- **[GapWhisper](https://github.com/Cipher-Faran/GapWhisper)** — Air-gapped acoustic data-transfer desktop utility (X25519 + AES-256-GCM over ultrasonic/audible sound)
- **[ZyphClip](https://github.com/Cipher-Faran/ZyphClip)** — Lightweight Rust & Tauri desktop clipboard manager with privacy vault & tracking-link warnings
- **[Vivex](https://github.com/Cipher-Faran/Vivex)** — Low-end-friendly university viva preparation studio with offline mode & dual-API question generation
- **[TalonBar](https://github.com/Cipher-Faran/TalonBar)** — Fast, minimalist desktop utility & quick-action bar for low-resource Windows workflows
