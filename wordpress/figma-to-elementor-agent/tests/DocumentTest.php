<?php

use PHPUnit\Framework\TestCase;

final class DocumentTest extends TestCase {
	public function test_builds_nested_native_tree_and_updates_control(): void {
		$document = new FTE_Document( new FTE_Validator() );
		$result = $document->apply(
			array(),
			array(
				array( 'op' => 'create_node', 'nodeId' => 'aaaaaaaa', 'sourceNodeId' => '3:3', 'parentId' => null, 'index' => 0, 'nodeType' => 'container', 'widgetType' => null ),
				array( 'op' => 'create_node', 'nodeId' => 'bbbbbbbb', 'sourceNodeId' => '4:10', 'parentId' => 'aaaaaaaa', 'index' => 0, 'nodeType' => 'widget', 'widgetType' => 'heading' ),
				array( 'op' => 'set_control', 'nodeId' => 'bbbbbbbb', 'control' => 'title', 'value' => 'Life, above it all.' ),
			)
		);
		self::assertIsArray( $result );
		self::assertSame( 'container', $result['elements'][0]['elType'] );
		self::assertSame( 'heading', $result['elements'][0]['elements'][0]['widgetType'] );
		self::assertSame( 'Life, above it all.', $result['elements'][0]['elements'][0]['settings']['title'] );
		self::assertSame( 2, FTE_Document::count_elements( $result['elements'] ) );
	}
}
