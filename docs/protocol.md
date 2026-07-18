# Protocol v1

The CLI and WordPress plugin communicate over authenticated HTTPS at `/wp-json/fte/v1`.

## Contracts

`DesignIR` is produced by the deterministic local interpreter or supplied as an explicitly reviewed local file. It contains a semantic node tree, desktop bounds, inferred responsive values, source provenance, confidence, and capability annotations.

`ElementorOperationBatch` is deterministic and includes:

- Protocol, run, and idempotency identities.
- Expected document version and managed target.
- Immutable Figma file/node/version/hash identity.
- Up to 10,000 allowlisted operations.

Supported operations are `create_node`, `set_control`, `set_responsive_control`, `attach_media`, `move_node`, and `remove_node`. Element IDs are deterministic eight-character hexadecimal values derived from the Figma source identity.

## REST resources

| Method | Route | Behavior |
| --- | --- | --- |
| GET | `/capabilities` | Reports protocol and WordPress/PHP/Elementor compatibility. |
| POST | `/media` | Validates base64 image bytes and SHA-256, then deduplicates by hash. |
| POST | `/drafts/validate` | Validates a complete batch without changing WordPress. |
| POST | `/drafts` | Creates one idempotent managed Elementor draft. |
| PATCH | `/drafts/{id}` | Applies a version-checked batch to a managed draft. |
| GET | `/drafts/{id}/snapshot` | Returns safe metadata, source mapping, and a short-lived preview URL. |
| POST | `/drafts/{id}/rollback` | Restores the pre-patch document or an owned revision. |
| POST | `/drafts/{id}/regenerate` | Regenerates only the target page's Elementor CSS. |

## Concurrency and rollback

The plugin compares `expectedDocumentVersion` with `_fte_document_version` before every patch. A mismatch returns HTTP 409. Before a patch it records the complete current document/source map and asks WordPress to create a revision. Failed or regressive repairs use the rollback endpoint; document versions continue increasing after a rollback so stale batches remain invalid.

## Elementor storage

The plugin alone converts operations into `_elementor_data`. The controller never submits raw Elementor documents. Only page-scoped builder metadata and `_fte_*` management metadata are written.
