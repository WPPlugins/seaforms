<?php
/**
 * The Seaforms block on the page.
 *
 * @var array $attributes The block's attributes.
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

// The form's HTML, with only what our renderer draws (includes/kses.php).
echo wp_kses( seaforms_render_form( isset( $attributes['formId'] ) ? (string) $attributes['formId'] : '', get_block_wrapper_attributes() ), seaforms_allowed_html(), seaforms_allowed_protocols() );
