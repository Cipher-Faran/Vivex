# Development and build guide

## Tools

- Bun for dependency installation and tests; commit `Code/bun.lock` when dependencies change.
- Node.js 22.12+ or Node 24 LTS for Vite and the Node postbuild script.
- For Windows desktop builds: Rust with the MSVC toolchain, Microsoft C++ Build Tools with the desktop C++ workload, and WebView2. See [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/).
- NSIS 3 (`makensis` on PATH) only for the custom installer.

## Web development

From the repository root:

```sh
cd Code
bun install --frozen-lockfile
bun run dev
```

Vite runs the React frontend and Cloudflare Worker together. Use the URL in the terminal; port 5173 is preferred but another port may be used if it is occupied.

Use a personal key in the app, or copy `.dev.vars.example` to `.dev.vars` in `Code/` and fill in the provider you need. `.dev.vars` must remain untracked. Server environment keys take precedence over request-header keys. Do not set production secrets in frontend variables.

```sh
bun run typecheck
bun test tests
bun run build
```

Build output is `Code/dist/client/` for frontend assets and `Code/dist/saas_landing/index.js` for the Worker. The existing Worker deployment name is retained for compatibility with `deploy.json`.

## Windows executable

Run the web build first, then build the Rust application:

```powershell
Set-Location Code
bun install --frozen-lockfile
bun run build
Set-Location src-tauri
cargo build --release --locked
```

The native Windows output is `Code/src-tauri/target/release/vivex.exe`. This uses the embedded frontend configured in `tauri.conf.json`; the Worker is not needed at runtime in the desktop application. Native commands call cloud services directly.

## Custom Windows installer

From the repository root after building the executable:

```powershell
Copy-Item Code/src-tauri/target/release/vivex.exe Code/Vivex.exe
Push-Location Code/installer
try { makensis Vivex-Setup.nsi } finally { Pop-Location }
```

The NSIS script requires `Code/Vivex.exe` and outputs `Code/installer/Vivex Setup.exe`. Those generated files are ignored by Git. It installs per user under `%LOCALAPPDATA%\Programs\Vivex` and adds uninstall registration and shortcuts. The custom installer does not install WebView2; make sure the target PC has the runtime.

Do not overwrite the supplied `Portable/` and `Setup/` files until you intentionally prepare and validate a new release. See [release instructions](RELEASING.md).

## Legacy Electron wrapper

`Code/desktop/` is retained as historical source. It is not part of the primary build or CI, and it expects generated `build/main.cjs` and `web/` files. A clean clone does not include those outputs. Prefer Tauri for supported builds.

## Deployment

The existing `Code/deploy.json` describes the Worker and frontend assets. Configure production provider keys as deployment secrets, not committed files. The existing `.sites.json` binding is local to the original site and excluded from Git. This repository setup does not publish or change that site.

Before deploying a Worker with a shared provider key, add authentication and request/rate controls appropriate to your deployment. The existing public endpoints do not provide a multi-user account or quota-management system.
