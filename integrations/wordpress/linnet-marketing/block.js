( function ( blocks, blockEditor, components, element, i18n ) {
	var el = element.createElement;
	var __ = i18n.__;
	blocks.registerBlockType( 'linnet/form', {
		edit: function ( props ) {
			return el( 'div', blockEditor.useBlockProps(),
				el( components.Placeholder, { icon: 'email', label: __( 'Marketing form', 'linnet-marketing' ), instructions: __( 'Visitors see the form here. The id is the last part of the form’s address.', 'linnet-marketing' ) },
					el( components.TextControl, {
						label: __( 'Form id', 'linnet-marketing' ),
						value: props.attributes.id,
						onChange: function ( id ) { props.setAttributes( { id: id.trim().replace( /^.*\/f\//, '' ) } ); }
					} )
				)
			);
		},
		save: function () { return null; } // rendered by PHP
	} );
} )( window.wp.blocks, window.wp.blockEditor, window.wp.components, window.wp.element, window.wp.i18n );
