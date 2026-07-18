<?php

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class FTE_Plugin {
	private static ?FTE_Plugin $instance = null;

	public static function instance(): FTE_Plugin {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	public static function activate(): void {
		$role = get_role( 'administrator' );
		if ( $role && ! $role->has_cap( 'fte_manage' ) ) {
			$role->add_cap( 'fte_manage' );
		}
	}

	private function __construct() {
		add_action( 'rest_api_init', array( new FTE_REST_Controller(), 'register_routes' ) );
		add_filter( 'query_vars', array( $this, 'query_vars' ) );
		add_action( 'pre_get_posts', array( $this, 'allow_token_preview' ) );
		add_action( 'template_redirect', array( $this, 'disable_cache_for_preview' ), 1 );
		add_filter( 'redirect_canonical', array( $this, 'disable_preview_canonical_redirect' ) );
	}

	public function query_vars( array $vars ): array {
		$vars[] = 'fte_preview';
		return $vars;
	}

	public function allow_token_preview( WP_Query $query ): void {
		if ( ! $query->is_main_query() || is_admin() ) {
			return;
		}
		$post_id = isset( $_GET['page_id'] ) ? absint( $_GET['page_id'] ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$token   = isset( $_GET['fte_preview'] ) ? sanitize_text_field( wp_unslash( $_GET['fte_preview'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		if ( $this->valid_preview_token( $post_id, $token ) ) {
			$query->set( 'post_status', 'draft' );
			$query->set( 'p', $post_id );
			$query->set( 'post_type', 'page' );
		}
	}

	public function disable_cache_for_preview(): void {
		$post_id = isset( $_GET['page_id'] ) ? absint( $_GET['page_id'] ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$token   = isset( $_GET['fte_preview'] ) ? sanitize_text_field( wp_unslash( $_GET['fte_preview'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		if ( $this->valid_preview_token( $post_id, $token ) ) {
			nocache_headers();
		}
	}

	public function disable_preview_canonical_redirect( $redirect_url ) {
		$post_id = isset( $_GET['page_id'] ) ? absint( $_GET['page_id'] ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$token   = isset( $_GET['fte_preview'] ) ? sanitize_text_field( wp_unslash( $_GET['fte_preview'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		return $this->valid_preview_token( $post_id, $token ) ? false : $redirect_url;
	}

	public static function preview_url( int $post_id ): string {
		$expires   = time() + 15 * MINUTE_IN_SECONDS;
		$signature = hash_hmac( 'sha256', $post_id . '|' . $expires, wp_salt( 'auth' ) );
		$token     = $expires . '.' . $signature;
		return add_query_arg(
			array(
				'page_id'     => $post_id,
				'fte_preview' => $token,
			),
			home_url( '/' )
		);
	}

	private function valid_preview_token( int $post_id, string $token ): bool {
		if ( $post_id <= 0 || '1' !== get_post_meta( $post_id, '_fte_managed', true ) ) {
			return false;
		}
		$parts = explode( '.', $token, 2 );
		if ( 2 !== count( $parts ) || ! ctype_digit( $parts[0] ) || (int) $parts[0] < time() ) {
			return false;
		}
		$expected = hash_hmac( 'sha256', $post_id . '|' . $parts[0], wp_salt( 'auth' ) );
		return hash_equals( $expected, $parts[1] );
	}
}
