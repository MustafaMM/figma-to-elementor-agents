<?php

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class FTE_Document {
	private FTE_Validator $validator;

	public function __construct( FTE_Validator $validator ) {
		$this->validator = $validator;
	}

	public function apply( array $elements, array $operations, array $existing_source_map = array() ) {
		$source_map = $existing_source_map;
		foreach ( $operations as $operation ) {
			$result = $this->apply_operation( $elements, $operation, $source_map );
			if ( is_wp_error( $result ) ) {
				return $result;
			}
		}
		return array( 'elements' => array_values( $elements ), 'sourceMap' => $source_map );
	}

	public static function count_elements( array $elements ): int {
		$count = 0;
		foreach ( $elements as $element ) {
			++$count;
			$count += self::count_elements( isset( $element['elements'] ) && is_array( $element['elements'] ) ? $element['elements'] : array() );
		}
		return $count;
	}

	private function apply_operation( array &$elements, array $operation, array &$source_map ) {
		switch ( $operation['op'] ) {
			case 'create_node':
				if ( null !== $this->find_path( $elements, $operation['nodeId'] ) ) {
					return new WP_Error( 'fte_node_exists', 'The operation attempted to create an existing node.', array( 'status' => 409 ) );
				}
				$node = array(
					'id'       => $operation['nodeId'],
					'elType'   => $operation['nodeType'],
					'settings' => array(),
					'elements' => array(),
				);
				if ( 'container' === $operation['nodeType'] ) {
					$node['isInner'] = false;
				} else {
					$node['widgetType'] = $operation['widgetType'];
				}
				$result = $this->insert_node( $elements, $node, $operation['parentId'], $operation['index'] );
				if ( is_wp_error( $result ) ) {
					return $result;
				}
				$source_map[ $operation['sourceNodeId'] ] = $operation['nodeId'];
				return true;
			case 'set_control':
				return $this->set_control( $elements, $operation['nodeId'], $operation['control'], $operation['value'] );
			case 'set_responsive_control':
				return $this->set_control( $elements, $operation['nodeId'], $operation['control'] . '_' . $operation['device'], $operation['value'], $operation['control'] );
			case 'attach_media':
				$url = wp_get_attachment_url( $operation['attachmentId'] );
				if ( ! $url ) {
					return new WP_Error( 'fte_media_missing', 'Attachment URL could not be resolved.', array( 'status' => 409 ) );
				}
				return $this->set_control(
					$elements,
					$operation['nodeId'],
					$operation['control'],
					array( 'id' => $operation['attachmentId'], 'url' => $url ),
					$operation['control']
				);
			case 'remove_node':
				$removed = null;
				if ( ! $this->extract_node( $elements, $operation['nodeId'], $removed ) ) {
					return new WP_Error( 'fte_node_missing', 'Node to remove was not found.', array( 'status' => 409 ) );
				}
				$source_map = array_filter( $source_map, static fn( $id ) => $id !== $operation['nodeId'] );
				return true;
			case 'move_node':
				$moved = null;
				if ( ! $this->extract_node( $elements, $operation['nodeId'], $moved ) || ! is_array( $moved ) ) {
					return new WP_Error( 'fte_node_missing', 'Node to move was not found.', array( 'status' => 409 ) );
				}
				$result = $this->insert_node( $elements, $moved, $operation['parentId'], $operation['index'] );
				if ( is_wp_error( $result ) ) {
					return $result;
				}
				return true;
		}
		return new WP_Error( 'fte_operation_blocked', 'Unsupported operation.', array( 'status' => 400 ) );
	}

	private function set_control( array &$elements, string $node_id, string $control_key, $value, ?string $base_control = null ) {
		$path = $this->find_path( $elements, $node_id );
		if ( null === $path ) {
			return new WP_Error( 'fte_node_missing', 'Node for control update was not found.', array( 'status' => 409 ) );
		}
		$node =& $this->node_reference( $elements, $path );
		if ( ! isset( $node['settings'] ) || ! is_array( $node['settings'] ) ) {
			$node['settings'] = array();
		}
		$node['settings'][ $control_key ] = $this->validator->sanitize_control_value( $base_control ?? $control_key, $value );
		return true;
	}

	private function insert_node( array &$elements, array $node, ?string $parent_id, int $index ) {
		if ( null === $parent_id ) {
			array_splice( $elements, min( $index, count( $elements ) ), 0, array( $node ) );
			return true;
		}
		$path = $this->find_path( $elements, $parent_id );
		if ( null === $path ) {
			return new WP_Error( 'fte_parent_missing', 'Parent node was not found.', array( 'status' => 409 ) );
		}
		$parent =& $this->node_reference( $elements, $path );
		if ( 'container' !== ( $parent['elType'] ?? '' ) ) {
			return new WP_Error( 'fte_parent_invalid', 'Widgets cannot contain child elements.', array( 'status' => 409 ) );
		}
		if ( ! isset( $parent['elements'] ) || ! is_array( $parent['elements'] ) ) {
			$parent['elements'] = array();
		}
		array_splice( $parent['elements'], min( $index, count( $parent['elements'] ) ), 0, array( $node ) );
		return true;
	}

	private function find_path( array $elements, string $node_id, array $prefix = array() ): ?array {
		foreach ( $elements as $index => $element ) {
			$path = array_merge( $prefix, array( $index ) );
			if ( ( $element['id'] ?? '' ) === $node_id ) {
				return $path;
			}
			$children = isset( $element['elements'] ) && is_array( $element['elements'] ) ? $element['elements'] : array();
			$found    = $this->find_path( $children, $node_id, array_merge( $path, array( 'elements' ) ) );
			if ( null !== $found ) {
				return $found;
			}
		}
		return null;
	}

	private function &node_reference( array &$elements, array $path ) {
		$reference =& $elements;
		foreach ( $path as $segment ) {
			$reference =& $reference[ $segment ];
		}
		return $reference;
	}

	private function extract_node( array &$elements, string $node_id, &$removed ): bool {
		foreach ( $elements as $index => &$element ) {
			if ( ( $element['id'] ?? '' ) === $node_id ) {
				$removed = $element;
				array_splice( $elements, $index, 1 );
				return true;
			}
			if ( isset( $element['elements'] ) && is_array( $element['elements'] ) && $this->extract_node( $element['elements'], $node_id, $removed ) ) {
				return true;
			}
		}
		unset( $element );
		return false;
	}
}
