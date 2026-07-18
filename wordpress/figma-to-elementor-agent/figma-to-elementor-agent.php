<?php
/**
 * Plugin Name: Restricted Figma to Elementor Agent
 * Description: A draft-only, allowlisted operation layer for the Figma-to-Elementor CLI.
 * Version: 0.1.0
 * Requires at least: 6.6
 * Requires PHP: 8.1
 * Author: MustafaMM
 * Text Domain: figma-to-elementor-agent
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'FTE_VERSION', '0.1.0' );
define( 'FTE_PROTOCOL_VERSION', '1.0' );
define( 'FTE_PLUGIN_FILE', __FILE__ );
define( 'FTE_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );

require_once FTE_PLUGIN_DIR . 'includes/class-fte-validator.php';
require_once FTE_PLUGIN_DIR . 'includes/class-fte-document.php';
require_once FTE_PLUGIN_DIR . 'includes/class-fte-rest-controller.php';
require_once FTE_PLUGIN_DIR . 'includes/class-fte-plugin.php';

register_activation_hook( __FILE__, array( 'FTE_Plugin', 'activate' ) );
add_action( 'plugins_loaded', array( 'FTE_Plugin', 'instance' ) );
