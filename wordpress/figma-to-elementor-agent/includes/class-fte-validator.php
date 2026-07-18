<?php

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class FTE_Validator {
	public const WIDGETS = array( 'heading', 'text-editor', 'image', 'button', 'divider', 'spacer', 'icon', 'icon-list' );

	public const CONTROLS = array(
		'content_width', 'flex_direction', 'flex_wrap', 'justify_content', 'align_items', 'gap', 'width', 'min_height',
		'padding', 'button_padding', 'margin', 'position', 'z_index', 'background_background', 'background_color', 'background_image',
		'background_position', 'background_size', 'background_color_b', 'background_gradient_type',
		'background_gradient_angle', 'background_gradient_position', 'background_overlay_background', 'background_overlay_color',
		'background_overlay_opacity', 'border_border', 'border_width', 'border_color', 'border_radius', 'opacity',
		'title', 'header_size', 'align', 'typography_typography', 'typography_font_family', 'typography_font_size',
		'typography_font_weight', 'typography_line_height', 'typography_letter_spacing', 'text_color', 'editor', 'text',
		'link', 'image', 'image_size', 'space', 'selected_icon', 'icon_list', 'html_tag',
	);

	public const RESPONSIVE_CONTROLS = array(
		'flex_direction', 'justify_content', 'align_items', 'gap', 'width', 'min_height', 'padding', 'button_padding', 'margin',
		'border_width', 'border_radius', 'align', 'typography_font_size', 'typography_line_height',
		'typography_letter_spacing', 'space',
	);

	public function validate_batch( $batch, ?int $route_post_id = null ) {
		if ( ! is_array( $batch ) ) {
			return new WP_Error( 'fte_invalid_batch', 'Batch must be a JSON object.', array( 'status' => 400 ) );
		}
		$required = array( 'protocolVersion', 'runId', 'idempotencyKey', 'expectedDocumentVersion', 'targetPostId', 'source', 'operations' );
		if ( array_diff( $required, array_keys( $batch ) ) ) {
			return new WP_Error( 'fte_invalid_batch', 'Batch is missing required fields.', array( 'status' => 400 ) );
		}
		if ( FTE_PROTOCOL_VERSION !== $batch['protocolVersion'] ) {
			return new WP_Error( 'fte_protocol_mismatch', 'Unsupported protocol version.', array( 'status' => 409 ) );
		}
		if ( ! wp_is_uuid( $batch['runId'] ) || ! is_string( $batch['idempotencyKey'] ) || strlen( $batch['idempotencyKey'] ) < 16 || strlen( $batch['idempotencyKey'] ) > 128 ) {
			return new WP_Error( 'fte_invalid_identity', 'Invalid run or idempotency identity.', array( 'status' => 400 ) );
		}
		if ( ! is_int( $batch['expectedDocumentVersion'] ) || $batch['expectedDocumentVersion'] < 0 ) {
			return new WP_Error( 'fte_invalid_version', 'Expected document version must be a non-negative integer.', array( 'status' => 400 ) );
		}
		$target = is_null( $batch['targetPostId'] ) ? null : absint( $batch['targetPostId'] );
		if ( null !== $route_post_id && $target !== $route_post_id ) {
			return new WP_Error( 'fte_target_mismatch', 'Batch target does not match the route.', array( 'status' => 409 ) );
		}
		if ( ! $this->valid_source( $batch['source'] ) ) {
			return new WP_Error( 'fte_invalid_source', 'Invalid source identity.', array( 'status' => 400 ) );
		}
		if ( ! is_array( $batch['operations'] ) || empty( $batch['operations'] ) || count( $batch['operations'] ) > 10000 ) {
			return new WP_Error( 'fte_invalid_operations', 'Operations must contain between 1 and 10000 items.', array( 'status' => 400 ) );
		}
		$created = array();
		foreach ( $batch['operations'] as $index => $operation ) {
			$result = $this->validate_operation( $operation, $created );
			if ( is_wp_error( $result ) ) {
				$result->add_data( array( 'status' => 400, 'operationIndex' => $index ) );
				return $result;
			}
		}
		return true;
	}

	public function sanitize_control_value( string $control, $value ) {
		if ( 'editor' === $control ) {
			return wp_kses_post( (string) $value );
		}
		if ( in_array( $control, array( 'title', 'text' ), true ) ) {
			return sanitize_textarea_field( (string) $value );
		}
		if ( 'link' === $control ) {
			if ( ! is_array( $value ) || ! isset( $value['url'] ) ) {
				return array( 'url' => '', 'is_external' => false, 'nofollow' => false );
			}
			$url = (string) $value['url'];
			if ( str_starts_with( $url, '#' ) ) {
				$clean_url = '#' . sanitize_title( substr( $url, 1 ) );
			} else {
				$clean_url = esc_url_raw( $url, array( 'http', 'https', 'mailto', 'tel' ) );
			}
			return array(
				'url'         => $clean_url,
				'is_external' => ! empty( $value['is_external'] ),
				'nofollow'    => ! empty( $value['nofollow'] ),
			);
		}
		return $this->sanitize_json( $value );
	}

	private function valid_source( $source ): bool {
		return is_array( $source )
			&& isset( $source['fileKey'], $source['nodeId'], $source['fileVersion'], $source['sourceHash'] )
			&& is_string( $source['fileKey'] )
			&& is_string( $source['nodeId'] )
			&& is_string( $source['fileVersion'] )
			&& is_string( $source['sourceHash'] )
			&& 1 === preg_match( '/^[a-f0-9]{64}$/', $source['sourceHash'] );
	}

	private function validate_operation( $operation, array &$created ) {
		if ( ! is_array( $operation ) || empty( $operation['op'] ) || ! is_string( $operation['op'] ) ) {
			return new WP_Error( 'fte_invalid_operation', 'Operation must have a type.' );
		}
		if ( empty( $operation['nodeId'] ) || 1 !== preg_match( '/^[a-f0-9]{8}$/', $operation['nodeId'] ) ) {
			return new WP_Error( 'fte_invalid_node', 'Operation has an invalid node id.' );
		}

		switch ( $operation['op'] ) {
			case 'create_node':
				if ( isset( $created[ $operation['nodeId'] ] ) ) {
					return new WP_Error( 'fte_duplicate_node', 'A node id may only be created once.' );
				}
				if ( empty( $operation['sourceNodeId'] ) || ! is_string( $operation['sourceNodeId'] ) || strlen( $operation['sourceNodeId'] ) > 160 ) {
					return new WP_Error( 'fte_invalid_source_node', 'Invalid source node id.' );
				}
				if ( ! in_array( $operation['nodeType'] ?? '', array( 'container', 'widget' ), true ) || ! is_int( $operation['index'] ?? null ) || $operation['index'] < 0 ) {
					return new WP_Error( 'fte_invalid_create', 'Invalid create operation.' );
				}
				if ( 'widget' === $operation['nodeType'] && ! in_array( $operation['widgetType'] ?? '', self::WIDGETS, true ) ) {
					return new WP_Error( 'fte_widget_blocked', 'The requested widget is not allowlisted.' );
				}
				if ( 'container' === $operation['nodeType'] && null !== ( $operation['widgetType'] ?? null ) ) {
					return new WP_Error( 'fte_invalid_create', 'Containers cannot have a widget type.' );
				}
				if ( null !== ( $operation['parentId'] ?? null ) && 1 !== preg_match( '/^[a-f0-9]{8}$/', $operation['parentId'] ) ) {
					return new WP_Error( 'fte_invalid_parent', 'Invalid parent id.' );
				}
				$created[ $operation['nodeId'] ] = true;
				break;
			case 'set_control':
				if ( ! in_array( $operation['control'] ?? '', self::CONTROLS, true ) || ! array_key_exists( 'value', $operation ) || ! $this->valid_json( $operation['value'] ) ) {
					return new WP_Error( 'fte_control_blocked', 'Control or control value is not allowlisted.' );
				}
				break;
			case 'set_responsive_control':
				if ( ! in_array( $operation['control'] ?? '', self::RESPONSIVE_CONTROLS, true ) || ! in_array( $operation['device'] ?? '', array( 'tablet', 'mobile' ), true ) || ! array_key_exists( 'value', $operation ) || ! $this->valid_json( $operation['value'] ) ) {
					return new WP_Error( 'fte_responsive_control_blocked', 'Responsive control is not allowlisted.' );
				}
				break;
			case 'move_node':
				if ( ! is_int( $operation['index'] ?? null ) || $operation['index'] < 0 || ( null !== ( $operation['parentId'] ?? null ) && 1 !== preg_match( '/^[a-f0-9]{8}$/', $operation['parentId'] ) ) ) {
					return new WP_Error( 'fte_invalid_move', 'Invalid move operation.' );
				}
				break;
			case 'remove_node':
				break;
			case 'attach_media':
				if ( ! in_array( $operation['control'] ?? '', array( 'image', 'background_image' ), true ) || ! is_int( $operation['attachmentId'] ?? null ) || $operation['attachmentId'] <= 0 || ! wp_attachment_is_image( $operation['attachmentId'] ) ) {
					return new WP_Error( 'fte_invalid_media', 'Media attachment is invalid or not an image.' );
				}
				break;
			default:
				return new WP_Error( 'fte_operation_blocked', 'Operation type is not allowlisted.' );
		}
		return true;
	}

	private function valid_json( $value, int $depth = 0 ): bool {
		if ( $depth > 12 ) {
			return false;
		}
		if ( is_null( $value ) || is_bool( $value ) || is_int( $value ) || is_float( $value ) ) {
			return true;
		}
		if ( is_string( $value ) ) {
			return strlen( $value ) <= 20000 && ! preg_match( '/<\s*script|javascript\s*:|expression\s*\(/i', $value );
		}
		if ( ! is_array( $value ) || count( $value ) > 200 ) {
			return false;
		}
		foreach ( $value as $key => $child ) {
			if ( is_string( $key ) && strlen( $key ) > 100 ) {
				return false;
			}
			if ( ! $this->valid_json( $child, $depth + 1 ) ) {
				return false;
			}
		}
		return true;
	}

	private function sanitize_json( $value ) {
		if ( is_null( $value ) || is_bool( $value ) || is_int( $value ) || is_float( $value ) ) {
			return $value;
		}
		if ( is_string( $value ) ) {
			return sanitize_text_field( $value );
		}
		$output = array();
		foreach ( (array) $value as $key => $child ) {
			$output[ is_int( $key ) ? $key : sanitize_key( $key ) ] = $this->sanitize_json( $child );
		}
		return $output;
	}
}
