# Contributing to Vivex

Start with [development setup](docs/DEVELOPMENT.md) and [architecture](docs/ARCHITECTURE.md). Keep changes focused and explain the user-visible behavior they improve.

## Before a pull request

From `Code/`, run:

```sh
bun install --frozen-lockfile
bun run typecheck
bun test tests
bun run build
```

For native changes, also build on Windows with `cargo build --release --locked` inside `Code/src-tauri/` after the frontend build. Include relevant regression tests for behavior changes. Record checks you could not run rather than marking them passed.

Do not commit API keys, `.dev.vars`, private student projects, local site bindings, dependency folders or build output. Update both frontend and backend contracts when changing examiner payloads. Keep the web Worker and Rust implementation aligned where they provide the same behavior.

Do not replace supplied Windows binaries as part of an unrelated code change. Releases need explicit smoke testing and updated checksums.

## Bugs and feature requests

For bugs, provide the app version, operating system, web/desktop mode, reproduction steps and the expected/actual result. Use a small synthetic project where possible and redact credentials and private content from logs and screenshots.

For feature requests, describe the student problem, an example workflow and how it relates to project viva preparation. Avoid unsupported accuracy or performance claims.

Contributions are made under the repository's MIT License. External dependencies retain their own licenses.
