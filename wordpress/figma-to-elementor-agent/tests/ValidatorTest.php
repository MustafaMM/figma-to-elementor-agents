<?php

use PHPUnit\Framework\TestCase;

final class ValidatorTest extends TestCase {
	private function batch( array $operations ): array {
		return array(
			'protocolVersion'        => '1.0',
			'runId'                 => '7f1e7cb4-2b51-4d86-bc80-e145b458f5db',
			'idempotencyKey'         => str_repeat( 'a', 64 ),
			'expectedDocumentVersion' => 0,
			'targetPostId'           => null,
			'source'                 => array( 'fileKey' => 'file', 'nodeId' => '3:2', 'fileVersion' => '1', 'sourceHash' => str_repeat( 'b', 64 ) ),
			'operations'             => $operations,
		);
	}

	public function test_accepts_allowlisted_native_widget(): void {
		$validator = new FTE_Validator();
		$result = $validator->validate_batch(
			$this->batch(
				array(
					array( 'op' => 'create_node', 'nodeId' => 'abcdef12', 'sourceNodeId' => '4:10', 'parentId' => null, 'index' => 0, 'nodeType' => 'widget', 'widgetType' => 'heading' ),
				)
			)
		);
		self::assertTrue( $result );
	}

	public function test_rejects_html_widget_and_unknown_control(): void {
		$validator = new FTE_Validator();
		self::assertInstanceOf(
			WP_Error::class,
			$validator->validate_batch( $this->batch( array( array( 'op' => 'create_node', 'nodeId' => 'abcdef12', 'sourceNodeId' => '4:10', 'parentId' => null, 'index' => 0, 'nodeType' => 'widget', 'widgetType' => 'html' ) ) ) )
		);
		self::assertInstanceOf(
			WP_Error::class,
			$validator->validate_batch( $this->batch( array( array( 'op' => 'set_control', 'nodeId' => 'abcdef12', 'control' => 'custom_css', 'value' => 'body{}' ) ) ) )
		);
	}

	public function test_rejects_script_like_values(): void {
		$validator = new FTE_Validator();
		$result = $validator->validate_batch( $this->batch( array( array( 'op' => 'set_control', 'nodeId' => 'abcdef12', 'control' => 'text', 'value' => '<script>alert(1)</script>' ) ) ) );
		self::assertInstanceOf( WP_Error::class, $result );
	}
}
