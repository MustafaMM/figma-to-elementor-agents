# Security model

## Trust boundaries

- Figma JSON, images, optional user-reviewed DesignIR, and WordPress responses are untrusted inputs.
- The runtime does not contact OpenAI or another model provider and has no AI API credential.
- The CLI can request operations but cannot bypass plugin validation.
- The plugin can modify only pages carrying `_fte_managed=1` and `post_status=draft`.

## Authentication

The CLI uses a WordPress Application Password over HTTPS. The authenticated user must have `fte_manage`, `edit_pages`, and `upload_files`. Interactive wp-admin passwords and browser cookies are not supported by the CLI.

## Input controls

- Protocol, UUIDs, hashes, IDs, operation count, route target, and document version are validated.
- Widgets and Elementor controls are enumerated independently in TypeScript and PHP.
- Unknown operations and HTML/custom-code controls are rejected.
- Script-like strings and unsafe link protocols are rejected; Text Editor content is passed through `wp_kses_post`.
- Media is supplied as bytes, restricted to PNG/JPEG/WebP, verified by WordPress file inspection, capped at 10 MB or the site's lower upload limit, and checked against SHA-256.

## Failure behavior

- Validation happens before page creation or mutation.
- New-page failures remove only the new page created by that request.
- Patch failures restore the saved revision where possible.
- QA repair regressions call rollback and stop.
- The system never publishes automatically.

## Operational guidance

- Use dedicated, revocable Figma and WordPress credentials.
- Keep `.env` outside version control and rotate credentials after experiments.
- Review the final run report before opening or publishing a draft.
- Install the plugin only on sites where its explicit draft-generation capability is desired.

## Cost and model boundary

The CLI uses deterministic local interpretation and repair. A CI guard rejects OpenAI SDK dependencies, API-key references, endpoints, or request calls in runtime source. The optional `handoff/CODEX.md` is a file-based workflow: the CLI neither launches Codex nor sends files to it.
