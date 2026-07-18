# Restricted Figma-to-Elementor Agent

A local, single-operator workflow that converts a Figma marketing-page frame into a responsive, editable Elementor Free draft. The runtime makes **zero paid AI API calls** and does not require an OpenAI API key.

The repository contains:

- `apps/cli`: the `fte` command-line controller.
- `packages/contracts`: versioned Zod contracts shared by the controller and protocol fixtures.
- `packages/core`: cached Figma ingestion, deterministic local interpretation, deterministic compilation, WordPress client, QA, and guarded local repair.
- `wordpress/figma-to-elementor-agent`: the draft-only WordPress operation plugin.

## Safety model

Local code converts the normalized Figma graph into schema-validated `DesignIR`. It does not contact a model. Deterministic code then compiles the design into an allowlisted operation batch, and the WordPress plugin independently validates every operation.

For a difficult design, `fte inspect` writes an optional Codex handoff beside the run artifacts. You can review or edit `design-ir.json` using the Codex product you already have, then run `fte build --run <id>`. The CLI itself never invokes Codex, the OpenAI API, or another paid model service.

The plugin refuses:

- Published or non-managed pages.
- Unknown widgets, controls, operations, or document protocols.
- HTML widgets, custom CSS, JavaScript, theme settings, global styles, templates, or arbitrary post meta.
- Stale document versions and mismatched route targets.
- Remote URL media ingestion; image bytes and SHA-256 must match.

Every patch is applied to a managed draft with a rollback payload and WordPress revision. Preview links use a 15-minute HMAC token and never publish the page.

See [Security](docs/security.md) and [Protocol](docs/protocol.md) for the precise boundary.

## Requirements

- Node.js 22+
- WordPress 6.6+
- PHP 8.1+
- Elementor Free 3.25+ using V3 Flexbox Containers
- A Figma token with `file_content:read` access to the source file
- A dedicated WordPress Application Password for a user with `fte_manage`, `edit_pages`, and `upload_files`

The integration follows the official [Figma file endpoints](https://developers.figma.com/docs/rest-api/file-endpoints/), [WordPress Application Password](https://developer.wordpress.org/reference/hooks/application_password_is_api_request/), and [Elementor data structure](https://developers.elementor.com/docs/data-structure/) documentation.

## Install

```powershell
git clone https://github.com/MustafaMM/figma-to-elementor-agents.git
cd figma-to-elementor-agents
npm install
npm run build
Copy-Item .env.example .env
```

Populate `.env` locally. Never commit it:

```dotenv
FIGMA_ACCESS_TOKEN=...
WP_SITE_URL=https://example.com
WP_USERNAME=fte-operator
WP_APPLICATION_PASSWORD=...
FTE_RUNS_DIR=.fte/runs
FTE_CACHE_DIR=.fte/cache
PLAYWRIGHT_BROWSERS_PATH=.fte/playwright
```

Build the WordPress plugin ZIP:

```powershell
npm run package:plugin
```

Install `dist/figma-to-elementor-agent.zip` in WordPress and activate it. Activation adds `fte_manage` to the Administrator role; it does not change Elementor, theme, template, permalink, or global-style settings.

## CLI

After `npm run build`, run the CLI with `node apps/cli/dist/index.js` or link the workspace package with `npm link --workspace apps/cli`.

```powershell
fte doctor --site https://example.com
fte inspect --figma "https://www.figma.com/design/FILE/Name?node-id=3-2"
fte build --figma "https://www.figma.com/design/FILE/Name?node-id=3-2" --site https://example.com
fte build --run 7f1e7cb4-2b51-4d86-bc80-e145b458f5db --site https://example.com
fte build --run 7f1e7cb4-2b51-4d86-bc80-e145b458f5db --design-ir C:\reviewed\design-ir.json --site https://example.com
fte verify --run 7f1e7cb4-2b51-4d86-bc80-e145b458f5db
fte rollback --run 7f1e7cb4-2b51-4d86-bc80-e145b458f5db
```

`build` returns:

- `0`: the draft passed the configured fidelity and health thresholds.
- `2`: a usable managed draft exists, but its measured fidelity is below threshold.
- `1`: a fatal error or QA/repair failure prevented a safely verified result.

## Run artifacts

Each run is stored under `.fte/runs/<run-id>` and contains:

- Cached Figma JSON, normalized graph, reference render, and downloaded assets.
- Schema-validated `DesignIR`.
- Initial and repair operation batches.
- Media deduplication results.
- Per-viewport screenshots and QA metrics.
- A redacted final report and resumable manifest.
- `handoff/CODEX.md` and context for optional review without an API call.

Secrets and Authorization headers are redacted before artifacts are written. Immutable Figma renders and assets are cached under `.fte/cache`, keyed by file version and node ID. Reusing `build --run` makes no additional Figma request.

## Cost boundary

- AI API calls made by this CLI: **0**.
- Required OpenAI API key: **none**.
- Figma REST requests are direct file reads and may be subject to your Figma plan's rate limits; the shared cache and `--run` mode reduce repeated calls.
- WordPress requests go only to the site you configure. Normal hosting, Figma, or existing Codex subscription costs are outside this repository.

## V1 boundaries

V1 targets ordinary marketing pages. It creates native Container, Heading, Text Editor, Image, Button, Divider, Spacer, Icon, and Icon List elements.

Functional forms, commerce, popups, dynamic content, Pro widgets, global templates, custom code, and custom motion are not generated. A visual form may be represented as a clearly reported static shell. Motion and gallery interactions retain their Figma-selected appearance and are recorded as deferred capabilities.

## Development

```powershell
npm run check
```

The local gate runs ESLint, parses all PHP sources, type-checks the workspaces, verifies the no-paid-AI runtime guard, executes Vitest, and creates the plugin ZIP. GitHub Actions additionally runs PHPUnit and WordPress Coding Standards on PHP 8.1 and 8.3.

The repository does not bundle API credentials, Figma assets, or generated WordPress content.
