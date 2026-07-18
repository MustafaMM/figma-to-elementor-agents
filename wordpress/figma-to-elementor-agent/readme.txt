=== Restricted Figma to Elementor Agent ===
Contributors: mustafamm
Requires at least: 6.6
Requires PHP: 8.1
Stable tag: 0.1.0
License: GPLv2 or later

A draft-only, allowlisted Elementor operation API for the companion local CLI.

== Description ==

This plugin does not contain an AI model. It validates versioned operation batches from the local Figma-to-Elementor CLI and creates or updates only drafts marked as managed by this plugin.

It does not publish pages or change Elementor Site Settings, theme settings, templates, menus, permalinks, global colors, global fonts, or custom code.

== Installation ==

1. Install and activate Elementor Free 3.25 or newer.
2. Upload and activate this plugin.
3. Create a dedicated WordPress Application Password for the CLI operator.
4. Run `fte doctor` before creating a draft.
