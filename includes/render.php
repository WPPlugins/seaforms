<?php
/**
 * Putting a form on a page: the block and the shortcode both print the stored HTML and ask for the
 * script that wakes it. A form that isn't stored prints nothing for visitors, and a note for editors.
 * Each form carries our stylesheet, so it never depends on another render of the page having printed it.
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

/**
 * The form's HTML inside a wrapper element.
 *
 * @param string $id       The form's id.
 * @param string $wrapper  Attributes for the wrapper (the block's own classes), already escaped.
 */
function seaforms_render_form( $id, $wrapper = '' ) {
	$form = seaforms_get_form( $id );
	if ( ! $form ) {
		if ( current_user_can( 'edit_posts' ) ) {
			return '<div ' . $wrapper . ' data-sf-missing=""><p>' . esc_html__( 'This Seaforms form isn\'t on this site yet. Open the block to put it here.', 'seaforms' ) . '</p></div>';
		}
		return '';
	}
	wp_enqueue_script( 'seaforms-wake' );
	static $times  = array();
	$times[ $id ] = ( isset( $times[ $id ] ) ? $times[ $id ] : 0 ) + 1;
	$html         = seaforms_form_here( $form['html'], $id, $times[ $id ], seaforms_page_address() );
	return '<div ' . ( '' !== $wrapper ? $wrapper : 'class="seaforms"' ) . '>' . $html . '</div>';
}

/**
 * The stored HTML as this place on this page needs it, so it also works before our script and without it:
 * the page's address, which visitors without JavaScript are sent back to, and for the second copy of a form
 * on a page its own ids, exactly as our renderer writes them for `instance` "2" (React reads the copy's
 * number off the form as it takes it over). A form stored by an earlier version gets its rules for visitors
 * without JavaScript out of `<noscript>` here (kses.php). wp_kses() may have put the attributes in another
 * order, so nothing here depends on it.
 *
 * @param string $html  The form's stored HTML.
 * @param string $id    The form's id.
 * @param int    $copy  Which copy this is on the page, from 1.
 * @param string $page  The page's address.
 */
function seaforms_form_here( $html, $id, $copy, $page ) {
	$html = preg_replace_callback(
		'/<input\b[^>]*\sdata-sf-page=""[^>]*>/',
		static function ( $m ) use ( $page ) {
			return str_replace( ' value=""', ' value="' . esc_url( $page ) . '"', $m[0] );
		},
		seaforms_without_noscript( $html ),
		1
	);
	if ( $copy < 2 ) {
		return $html;
	}
	$html = str_replace( array( 'sf-' . $id, 'sf-pay-' . $id, '/f/' . $id . '"' ), array( 'sf-' . $id . '-' . $copy, 'sf-pay-' . $id . '-' . $copy, '/f/' . $id . '?copy=' . $copy . '"' ), $html );
	return preg_replace( '/id="sf-done-' . preg_quote( $id, '/' ) . '-([^"]+)"/', 'id="sf-done-' . $id . '-$1-' . $copy . '"', $html );
}

/** This page's address, without its query. */
function seaforms_page_address() {
	$uri  = isset( $_SERVER['REQUEST_URI'] ) ? esc_url_raw( wp_unslash( $_SERVER['REQUEST_URI'] ) ) : '/';
	$home = wp_parse_url( home_url() );
	return $home['scheme'] . '://' . $home['host'] . ( isset( $home['port'] ) ? ':' . $home['port'] : '' ) . strtok( $uri, '?#' );
}


/** `[seaforms id="frm_…"]`, for the classic editor and page builders: the form, with only what our renderer draws. */
function seaforms_shortcode( $atts ) {
	$atts = shortcode_atts( array( 'id' => '' ), $atts, 'seaforms' );
	return wp_kses( seaforms_render_form( (string) $atts['id'] ), seaforms_allowed_html(), seaforms_allowed_protocols() );
}
