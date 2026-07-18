# Repository guidance

- Preserve the restricted operation boundary: local or reviewed `DesignIR` stops before compilation; only deterministic code may emit operation batches.
- Keep the runtime free of separately billed AI API calls; `npm run check:no-paid-ai-api` must pass.
- Never add HTML widgets, arbitrary Elementor JSON, custom CSS/JavaScript, publishing, or global WordPress mutations to V1.
- Keep TypeScript and PHP allowlists synchronized and update protocol fixtures when either changes.
- Run `npm run check` before committing. PHP/Composer tests also run in GitHub Actions.
- Do not commit `.env`, API credentials, WordPress exports, Figma asset downloads, `.fte` run artifacts, or plugin ZIPs.
