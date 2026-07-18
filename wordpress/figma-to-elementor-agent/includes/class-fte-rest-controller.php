<?php

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class FTE_REST_Controller {
	private FTE_Validator $validator;
	private FTE_Document $document;

	public function __construct() {
		$this->validator = new FTE_Validator();
		$this->document  = new FTE_Document( $this->validator );
	}

	public function register_routes(): void {
		register_rest_route( 'fte/v1', '/capabilities', array( 'methods' => WP_REST_Server::READABLE, 'callback' => array( $this, 'capabilities' ), 'permission_callback' => array( $this, 'permission' ) ) );
		register_rest_route( 'fte/v1', '/media', array( 'methods' => WP_REST_Server::CREATABLE, 'callback' => array( $this, 'media' ), 'permission_callback' => array( $this, 'permission' ) ) );
		register_rest_route( 'fte/v1', '/drafts/validate', array( 'methods' => WP_REST_Server::CREATABLE, 'callback' => array( $this, 'validate' ), 'permission_callback' => array( $this, 'permission' ) ) );
		register_rest_route( 'fte/v1', '/drafts', array( 'methods' => WP_REST_Server::CREATABLE, 'callback' => array( $this, 'create_draft' ), 'permission_callback' => array( $this, 'permission' ) ) );
		register_rest_route( 'fte/v1', '/drafts/(?P<id>\d+)', array( 'methods' => 'PATCH', 'callback' => array( $this, 'patch_draft' ), 'permission_callback' => array( $this, 'permission' ) ) );
		register_rest_route( 'fte/v1', '/drafts/(?P<id>\d+)/snapshot', array( 'methods' => WP_REST_Server::READABLE, 'callback' => array( $this, 'snapshot_route' ), 'permission_callback' => array( $this, 'permission' ) ) );
		register_rest_route( 'fte/v1', '/drafts/(?P<id>\d+)/rollback', array( 'methods' => WP_REST_Server::CREATABLE, 'callback' => array( $this, 'rollback' ), 'permission_callback' => array( $this, 'permission' ) ) );
		register_rest_route( 'fte/v1', '/drafts/(?P<id>\d+)/regenerate', array( 'methods' => WP_REST_Server::CREATABLE, 'callback' => array( $this, 'regenerate' ), 'permission_callback' => array( $this, 'permission' ) ) );
	}

	public function permission() {
		if ( ! is_ssl() ) {
			return new WP_Error( 'fte_https_required', 'HTTPS is required.', array( 'status' => 403 ) );
		}
		if ( ! current_user_can( 'fte_manage' ) || ! current_user_can( 'edit_pages' ) || ! current_user_can( 'upload_files' ) ) {
			return new WP_Error( 'fte_forbidden', 'The authenticated user lacks the required Figma-to-Elementor capabilities.', array( 'status' => 403 ) );
		}
		return true;
	}

	public function capabilities(): WP_REST_Response {
		global $wp_version;
		$reasons          = array();
		$elementor_active = defined( 'ELEMENTOR_VERSION' ) && class_exists( '\\Elementor\\Plugin' );
		$elementor_version = $elementor_active ? ELEMENTOR_VERSION : null;
		$atomic            = false;
		$v3_containers     = false;
		if ( $elementor_active ) {
			try {
				$experiments = \Elementor\Plugin::$instance->experiments;
				$atomic      = $experiments && method_exists( $experiments, 'is_feature_active' ) && $experiments->is_feature_active( 'e_atomic_elements' );
				$v3_containers = version_compare( ELEMENTOR_VERSION, '3.25.0', '>=' )
					&& ( version_compare( ELEMENTOR_VERSION, '4.0.0', '>=' )
						|| ( $experiments && method_exists( $experiments, 'is_feature_active' ) && $experiments->is_feature_active( 'container' ) ) );
			} catch ( Throwable $error ) {
				$atomic        = false;
				$v3_containers = version_compare( ELEMENTOR_VERSION, '4.0.0', '>=' );
			}
		}
		if ( version_compare( PHP_VERSION, '8.1.0', '<' ) ) $reasons[] = 'PHP 8.1 or newer is required.';
		if ( version_compare( $wp_version, '6.6.0', '<' ) ) $reasons[] = 'WordPress 6.6 or newer is required.';
		if ( ! $elementor_active ) $reasons[] = 'Elementor Free is not active.';
		if ( $elementor_active && ! $v3_containers ) $reasons[] = 'Elementor 3.25 or newer with V3 containers is required.';
		if ( $atomic ) $reasons[] = 'Elementor Atomic/V4 document mode is not supported.';

		return new WP_REST_Response(
			array(
				'protocolVersion' => FTE_PROTOCOL_VERSION,
				'wordpressVersion' => $wp_version,
				'phpVersion'       => PHP_VERSION,
				'elementorVersion' => $elementor_version,
				'elementorActive'  => $elementor_active,
				'v3Containers'     => $v3_containers,
				'atomicV4Active'   => $atomic,
				'supported'        => empty( $reasons ),
				'reasons'          => $reasons,
				'widgets'          => FTE_Validator::WIDGETS,
				'controls'         => FTE_Validator::CONTROLS,
				'maxUploadBytes'   => min( wp_max_upload_size(), 10 * MB_IN_BYTES ),
			)
		);
	}

	public function validate( WP_REST_Request $request ) {
		$batch  = $request->get_json_params()['batch'] ?? null;
		$result = $this->validator->validate_batch( $batch );
		if ( is_wp_error( $result ) ) return $result;
		return new WP_REST_Response( array( 'valid' => true, 'operationCount' => count( $batch['operations'] ) ) );
	}

	public function media( WP_REST_Request $request ) {
		$body = $request->get_json_params();
		foreach ( array( 'filename', 'mimeType', 'contentBase64', 'sha256', 'alt' ) as $field ) {
			if ( ! isset( $body[ $field ] ) || ! is_string( $body[ $field ] ) ) {
				return new WP_Error( 'fte_invalid_media', 'Media payload is incomplete.', array( 'status' => 400 ) );
			}
		}
		if ( ! in_array( $body['mimeType'], array( 'image/png', 'image/jpeg', 'image/webp' ), true ) || 1 !== preg_match( '/^[a-f0-9]{64}$/', $body['sha256'] ) ) {
			return new WP_Error( 'fte_invalid_media', 'Media type or hash is invalid.', array( 'status' => 400 ) );
		}
		$existing = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_status'    => 'inherit',
				'posts_per_page' => 1,
				'fields'         => 'ids',
				'meta_key'       => '_fte_source_hash', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
				'meta_value'     => $body['sha256'], // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
			)
		);
		if ( $existing ) {
			return new WP_REST_Response( array( 'attachmentId' => $existing[0], 'url' => wp_get_attachment_url( $existing[0] ), 'deduplicated' => true, 'sha256' => $body['sha256'] ) );
		}
		$bytes = base64_decode( $body['contentBase64'], true );
		if ( false === $bytes || strlen( $bytes ) > min( wp_max_upload_size(), 10 * MB_IN_BYTES ) ) {
			return new WP_Error( 'fte_media_too_large', 'Media bytes are invalid or exceed the upload limit.', array( 'status' => 413 ) );
		}
		if ( ! hash_equals( $body['sha256'], hash( 'sha256', $bytes ) ) ) {
			return new WP_Error( 'fte_media_hash_mismatch', 'Media hash did not match the uploaded bytes.', array( 'status' => 400 ) );
		}
		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/media.php';
		require_once ABSPATH . 'wp-admin/includes/image.php';
		$filename = sanitize_file_name( $body['filename'] );
		$tmp      = wp_tempnam( $filename );
		if ( ! $tmp || false === file_put_contents( $tmp, $bytes ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
			return new WP_Error( 'fte_media_write_failed', 'Could not stage the media upload.', array( 'status' => 500 ) );
		}
		$verified = wp_check_filetype_and_ext( $tmp, $filename );
		if ( empty( $verified['type'] ) || $verified['type'] !== $body['mimeType'] ) {
			wp_delete_file( $tmp );
			return new WP_Error( 'fte_media_type_mismatch', 'Uploaded bytes do not match the declared image type.', array( 'status' => 400 ) );
		}
		$attachment_id = media_handle_sideload( array( 'name' => $filename, 'tmp_name' => $tmp ), 0, sanitize_text_field( $body['alt'] ) );
		if ( is_wp_error( $attachment_id ) ) {
			wp_delete_file( $tmp );
			return $attachment_id;
		}
		update_post_meta( $attachment_id, '_wp_attachment_image_alt', sanitize_text_field( $body['alt'] ) );
		update_post_meta( $attachment_id, '_fte_source_hash', $body['sha256'] );
		return new WP_REST_Response( array( 'attachmentId' => $attachment_id, 'url' => wp_get_attachment_url( $attachment_id ), 'deduplicated' => false, 'sha256' => $body['sha256'] ) );
	}

	public function create_draft( WP_REST_Request $request ) {
		$body  = $request->get_json_params();
		$batch = $body['batch'] ?? null;
		$result = $this->validator->validate_batch( $batch );
		if ( is_wp_error( $result ) ) return $result;
		if ( null !== $batch['targetPostId'] || 0 !== $batch['expectedDocumentVersion'] ) {
			return new WP_Error( 'fte_invalid_create_target', 'New drafts require a null target and version zero.', array( 'status' => 409 ) );
		}
		$existing = get_posts(
			array(
				'post_type'      => 'page',
				'post_status'    => 'draft',
				'posts_per_page' => 1,
				'fields'         => 'ids',
				'meta_key'       => '_fte_idempotency_key', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
				'meta_value'     => $batch['idempotencyKey'], // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
			)
		);
		if ( $existing ) return new WP_REST_Response( $this->snapshot( $existing[0] ) );

		$title    = sanitize_text_field( $body['title'] ?? 'Figma Elementor Draft' );
		$template = 'full-width' === ( $body['template'] ?? 'canvas' ) ? 'elementor_header_footer' : 'elementor_canvas';
		$post_id  = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'draft', 'post_title' => $title, 'post_name' => sanitize_title( $body['slug'] ?? '' ) ), true );
		if ( is_wp_error( $post_id ) ) return $post_id;
		try {
			$this->set_meta( $post_id, '_fte_managed', '1' );
			$this->set_meta( $post_id, '_fte_run_id', sanitize_text_field( $batch['runId'] ) );
			$this->set_meta( $post_id, '_fte_protocol_version', FTE_PROTOCOL_VERSION );
			$this->set_meta( $post_id, '_fte_source', wp_json_encode( $batch['source'] ) );
			$this->set_meta( $post_id, '_fte_idempotency_key', sanitize_text_field( $batch['idempotencyKey'] ) );
			$this->set_meta( $post_id, '_fte_document_version', 0 );
			$this->set_meta( $post_id, '_wp_page_template', $template );
			$applied = $this->document->apply( array(), $batch['operations'] );
			if ( is_wp_error( $applied ) ) {
				wp_delete_post( $post_id, true );
				return $applied;
			}
			$this->save_document( $post_id, $applied['elements'], $applied['sourceMap'], 1, $batch );
			return new WP_REST_Response( $this->snapshot( $post_id ), 201 );
		} catch ( Throwable $error ) {
			wp_delete_post( $post_id, true );
			return new WP_Error( 'fte_create_failed', 'Draft creation failed and was rolled back.', array( 'status' => 500 ) );
		}
	}

	public function patch_draft( WP_REST_Request $request ) {
		$post_id = absint( $request['id'] );
		$guard   = $this->guard_managed_draft( $post_id );
		if ( is_wp_error( $guard ) ) return $guard;
		$batch  = $request->get_json_params()['batch'] ?? null;
		$result = $this->validator->validate_batch( $batch, $post_id );
		if ( is_wp_error( $result ) ) return $result;
		$current_version = (int) get_post_meta( $post_id, '_fte_document_version', true );
		if ( $batch['expectedDocumentVersion'] !== $current_version ) {
			return new WP_Error( 'fte_version_conflict', 'The draft changed after the operation batch was created.', array( 'status' => 409, 'currentVersion' => $current_version ) );
		}
		$batch_hash = hash( 'sha256', wp_json_encode( $batch ) );
		if ( hash_equals( (string) get_post_meta( $post_id, '_fte_last_batch_hash', true ), $batch_hash ) ) {
			return new WP_REST_Response( $this->snapshot( $post_id ) );
		}
		$revision_id = wp_save_post_revision( $post_id );
		$elements    = $this->load_document( $post_id );
		$source_map  = json_decode( (string) get_post_meta( $post_id, '_fte_source_map', true ), true );
		$document_state = $this->capture_document_state( $post_id );
		$this->set_meta(
			$post_id,
			'_fte_rollback_payload',
			wp_json_encode(
				array(
					'elements'        => $elements,
					'sourceMap'       => is_array( $source_map ) ? $source_map : array(),
					'documentVersion' => $current_version,
					'lastBatchHash'   => (string) get_post_meta( $post_id, '_fte_last_batch_hash', true ),
					'revisionId'      => is_int( $revision_id ) && $revision_id > 0 ? $revision_id : null,
				)
			)
		);
		$applied     = $this->document->apply( $elements, $batch['operations'], is_array( $source_map ) ? $source_map : array() );
		if ( is_wp_error( $applied ) ) return $applied;
		try {
			$this->begin_transaction();
			$this->save_document( $post_id, $applied['elements'], $applied['sourceMap'], $current_version + 1, $batch );
			if ( is_int( $revision_id ) && $revision_id > 0 ) $this->set_meta( $post_id, '_fte_last_revision_id', $revision_id );
			$this->commit_transaction();
			return new WP_REST_Response( $this->snapshot( $post_id ) );
		} catch ( Throwable $error ) {
			$this->rollback_transaction();
			$this->restore_document_state( $post_id, $document_state );
			clean_post_cache( $post_id );
			return new WP_Error( 'fte_patch_failed', 'Patch failed and the previous managed document state was restored.', array( 'status' => 500 ) );
		}
	}

	public function snapshot_route( WP_REST_Request $request ) {
		$post_id = absint( $request['id'] );
		$guard   = $this->guard_managed_draft( $post_id );
		return is_wp_error( $guard ) ? $guard : new WP_REST_Response( $this->snapshot( $post_id ) );
	}

	public function rollback( WP_REST_Request $request ) {
		$post_id = absint( $request['id'] );
		$guard   = $this->guard_managed_draft( $post_id );
		if ( is_wp_error( $guard ) ) return $guard;
		$params      = $request->get_json_params();
		$revision_id = isset( $params['revisionId'] ) ? absint( $params['revisionId'] ) : 0;
		$payload          = json_decode( (string) get_post_meta( $post_id, '_fte_rollback_payload', true ), true );
		$payload_revision = is_array( $payload ) ? absint( $payload['revisionId'] ?? 0 ) : 0;
		if ( is_array( $payload ) && isset( $payload['elements'], $payload['sourceMap'], $payload['documentVersion'] ) && ( 0 === $revision_id || $revision_id === $payload_revision ) ) {
			$current_version = (int) get_post_meta( $post_id, '_fte_document_version', true );
			update_post_meta( $post_id, '_elementor_data', wp_slash( wp_json_encode( array_values( $payload['elements'] ) ) ) );
			update_post_meta( $post_id, '_fte_source_map', wp_json_encode( $payload['sourceMap'] ) );
			update_post_meta( $post_id, '_fte_document_version', $current_version + 1 );
			if ( ! empty( $payload['lastBatchHash'] ) ) {
				update_post_meta( $post_id, '_fte_last_batch_hash', sanitize_text_field( $payload['lastBatchHash'] ) );
			} else {
				delete_post_meta( $post_id, '_fte_last_batch_hash' );
			}
			wp_update_post( array( 'ID' => $post_id, 'post_status' => 'draft' ) );
			delete_post_meta( $post_id, '_fte_rollback_payload' );
			delete_post_meta( $post_id, '_fte_last_revision_id' );
			clean_post_cache( $post_id );
			return new WP_REST_Response( $this->snapshot( $post_id ) );
		}
		return new WP_Error( 'fte_revision_missing', 'No matching managed Elementor rollback payload is available.', array( 'status' => 409 ) );
	}

	public function regenerate( WP_REST_Request $request ) {
		$post_id = absint( $request['id'] );
		$guard   = $this->guard_managed_draft( $post_id );
		if ( is_wp_error( $guard ) ) return $guard;
		if ( ! class_exists( '\\Elementor\\Core\\Files\\CSS\\Post' ) ) {
			return new WP_Error( 'fte_elementor_css_unavailable', 'Elementor page CSS regeneration is unavailable.', array( 'status' => 503 ) );
		}
		$css = new \Elementor\Core\Files\CSS\Post( $post_id );
		$css->update();
		return new WP_REST_Response( array( 'regenerated' => true ) );
	}

	private function guard_managed_draft( int $post_id ) {
		$post = get_post( $post_id );
		if ( ! $post || 'page' !== $post->post_type || '1' !== get_post_meta( $post_id, '_fte_managed', true ) ) {
			return new WP_Error( 'fte_unmanaged_page', 'The target is not a page managed by this plugin.', array( 'status' => 403 ) );
		}
		if ( 'draft' !== $post->post_status ) {
			return new WP_Error( 'fte_draft_only', 'Only managed draft pages can be modified.', array( 'status' => 403 ) );
		}
		return true;
	}

	private function load_document( int $post_id ): array {
		$data = json_decode( (string) get_post_meta( $post_id, '_elementor_data', true ), true );
		return is_array( $data ) ? $data : array();
	}

	private function save_document( int $post_id, array $elements, array $source_map, int $version, array $batch ): void {
		$this->set_meta( $post_id, '_elementor_data', wp_slash( wp_json_encode( array_values( $elements ) ) ) );
		$this->set_meta( $post_id, '_elementor_edit_mode', 'builder' );
		$this->set_meta( $post_id, '_elementor_template_type', 'wp-page' );
		if ( defined( 'ELEMENTOR_VERSION' ) ) $this->set_meta( $post_id, '_elementor_version', ELEMENTOR_VERSION );
		$this->set_meta( $post_id, '_fte_source_map', wp_json_encode( $source_map ) );
		$this->set_meta( $post_id, '_fte_document_version', $version );
		$this->set_meta( $post_id, '_fte_last_batch_hash', hash( 'sha256', wp_json_encode( $batch ) ) );
		clean_post_cache( $post_id );
	}

	private function set_meta( int $post_id, string $key, $value ): void {
		$result = update_post_meta( $post_id, $key, $value );
		if ( false !== $result ) {
			return;
		}
		$actual   = get_post_meta( $post_id, $key, true );
		$expected = wp_unslash( $value );
		if ( $actual === $expected || ( is_scalar( $actual ) && is_scalar( $expected ) && (string) $actual === (string) $expected ) ) {
			return;
		}
		throw new RuntimeException( 'WordPress could not persist managed document metadata.' );
	}

	private function capture_document_state( int $post_id ): array {
		$keys  = array( '_elementor_data', '_elementor_edit_mode', '_elementor_template_type', '_elementor_version', '_fte_source_map', '_fte_document_version', '_fte_last_batch_hash', '_fte_last_revision_id' );
		$state = array();
		foreach ( $keys as $key ) {
			$state[ $key ] = array(
				'exists' => metadata_exists( 'post', $post_id, $key ),
				'value'  => get_post_meta( $post_id, $key, true ),
			);
		}
		return $state;
	}

	private function restore_document_state( int $post_id, array $state ): void {
		foreach ( $state as $key => $item ) {
			if ( ! empty( $item['exists'] ) ) {
				update_post_meta( $post_id, $key, $item['value'] );
			} else {
				delete_post_meta( $post_id, $key );
			}
		}
	}

	private function begin_transaction(): void {
		global $wpdb;
		if ( false === $wpdb->query( 'START TRANSACTION' ) ) { // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery
			throw new RuntimeException( 'Could not start the managed document transaction.' );
		}
	}

	private function commit_transaction(): void {
		global $wpdb;
		if ( false === $wpdb->query( 'COMMIT' ) ) { // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery
			throw new RuntimeException( 'Could not commit the managed document transaction.' );
		}
	}

	private function rollback_transaction(): void {
		global $wpdb;
		$wpdb->query( 'ROLLBACK' ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery
	}

	private function snapshot( int $post_id ): array {
		$post       = get_post( $post_id );
		$source_map = json_decode( (string) get_post_meta( $post_id, '_fte_source_map', true ), true );
		$elements   = $this->load_document( $post_id );
		return array(
			'postId'          => $post_id,
			'status'          => 'draft',
			'title'           => $post ? $post->post_title : '',
			'documentVersion' => (int) get_post_meta( $post_id, '_fte_document_version', true ),
			'sourceMap'       => is_array( $source_map ) ? $source_map : array(),
			'elementCount'    => FTE_Document::count_elements( $elements ),
			'editUrl'         => admin_url( 'post.php?post=' . $post_id . '&action=elementor' ),
			'previewUrl'      => FTE_Plugin::preview_url( $post_id ),
			'lastRevisionId'  => ( $revision = absint( get_post_meta( $post_id, '_fte_last_revision_id', true ) ) ) ? $revision : null,
		);
	}
}
