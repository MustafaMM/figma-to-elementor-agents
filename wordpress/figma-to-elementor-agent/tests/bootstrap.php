<?php

define( 'ABSPATH', __DIR__ . '/' );

class WP_Error {
	public string $code;
	public string $message;
	public array $data;

	public function __construct( string $code = '', string $message = '', array $data = array() ) {
		$this->code = $code;
		$this->message = $message;
		$this->data = $data;
	}

	public function add_data( array $data ): void {
		$this->data = $data;
	}
}

function is_wp_error( $value ): bool {
	return $value instanceof WP_Error;
}

function wp_is_uuid( $value ): bool {
	return is_string( $value ) && 1 === preg_match( '/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i', $value );
}

function wp_attachment_is_image( $id ): bool {
	return is_int( $id ) && $id > 0;
}

function sanitize_textarea_field( $value ): string {
	return strip_tags( (string) $value );
}

function sanitize_text_field( $value ): string {
	return trim( strip_tags( (string) $value ) );
}

function sanitize_key( $value ): string {
	return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $value ) );
}

function wp_kses_post( $value ): string {
	return preg_replace( '/<script\b[^>]*>.*?<\/script>/is', '', (string) $value );
}

function sanitize_title( $value ): string {
	return trim( preg_replace( '/[^a-z0-9]+/', '-', strtolower( (string) $value ) ), '-' );
}

function esc_url_raw( $value ): string {
	return filter_var( $value, FILTER_VALIDATE_URL ) ? (string) $value : '';
}

function wp_get_attachment_url( $id ): string {
	return 'https://example.com/uploads/' . (int) $id . '.png';
}

require_once dirname( __DIR__ ) . '/includes/class-fte-validator.php';
require_once dirname( __DIR__ ) . '/includes/class-fte-document.php';
