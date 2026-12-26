# Security and privacy

Do not put credentials, sensitive code or vulnerability details in public issues. If the repository offers GitHub private vulnerability reporting, use its Security tab. Otherwise contact the maintainer through a private channel they explicitly publish; no dedicated security mailbox or response SLA is currently declared.

## Current considerations

- Personal provider keys use local storage, not an encrypted OS credential store.
- Cloud examination shares code context and answer content with the configured provider. Voice and transcription can send text or audio to external services.
- The supplied Windows binaries are unsigned. Their included checksums establish file identity, not publisher trust or proof that they match the source.
- The current Tauri configuration has no Content Security Policy. Review the WebView configuration and permissions before wider deployment.
- The Worker does not include application-level user authentication or per-user quota management. Add appropriate access controls and rate limits before exposing a shared paid provider key.
- The desktop Edge speech integration depends on a service whose availability can change.

Keep `.dev.vars`, `.env` files and local deployment credentials out of Git. If a real key is accidentally published, revoke it with the provider; removing it from the latest commit alone does not revoke access.
