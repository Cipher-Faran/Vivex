# Releasing Vivex

## Prepare a candidate

1. Keep the version aligned in `Code/package.json`, `Code/src-tauri/Cargo.toml`, `Code/src-tauri/tauri.conf.json` and the application entry in `Code/src-tauri/Cargo.lock`. Update legacy Electron metadata only if releasing that wrapper.
2. Run the checks in [development setup](DEVELOPMENT.md), build the Windows executable and then the custom installer.
3. Smoke-test on a clean Windows environment: launch, folder selection, local questions, personal-key setup, cloud plan/grade/challenge, both languages, microphone, voice fallbacks, install and uninstall. Never include real keys in test reports.
4. Update `CHANGELOG.md` and record test evidence and known limitations.
5. For a new distribution, deliberately replace the appropriate files under `Portable/` and `Setup/`, rebuild the ZIP, and regenerate `checksums.sha256` using `scripts/update-checksums.ps1` from the repository root.

## Publish

Create a version tag only after validating the candidate. Publish a GitHub release with the executable, installer, ZIP and `checksums.sha256`, and a clear description of what was tested. Prefer release assets for future binary downloads rather than adding every build to Git history.

The supplied 0.1.0 files are an imported application snapshot. Do not describe them as newly rebuilt, signed or verified from source without the relevant build and test evidence.

CI runs frontend type checks, Bun tests, the frontend build, a Windows Rust build, and a custom installer build. A workflow definition alone is not evidence of a passing run. CI does not publish releases automatically.
