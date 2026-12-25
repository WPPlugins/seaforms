<?php
/**
 * The plugin's REST routes, for our panel's bridge in wp-admin and the page editor (called through
 * wp.apiFetch). WordPress's own cookie sign-in with its REST nonce: without the nonce a request
 * counts as signed out, so another site can't make a signed-in admin's browser call these. The HTML
 * is drawn by this plugin's own script (build/draw.js) from a definition it checked first.
 *
 *   GET seaforms/v1/forms        the stored forms (anyone who can edit posts: the block lists them)
 *   PUT seaforms/v1/forms/<id>   store a form's page HTML (only people allowed unfiltered HTML)
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'seaforms_rest_routes' );

function seaforms_rest_routes() {
	register_rest_route(
		'seaforms/v1',
		'/forms',
		array(
			'methods'             => WP_REST_Server::READABLE,
			'callback'            => 'seaforms_rest_list',
			'permission_callback' => static function () {
				return current_user_can( 'edit_posts' );
			},
		)
	);
	register_rest_route(
		'seaforms/v1',
		'/forms/(?P<id>[a-z0-9][a-z0-9_-]{0,63})',
		array(
			'methods'             => 'PUT',
			'callback'            => 'seaforms_rest_save',
			// The Custom HTML block's bar (on a multisite network, only super admins have it), though
			// the HTML is kept and printed with only what our renderer draws (kses.php).
			'permission_callback' => static function () {
				return current_user_can( 'edit_posts' ) && current_user_can( 'unfiltered_html' );
			},
			'args'                => array(
				'html'     => array(
					'type'     => 'string',
					'required' => true,
				),
				'revision' => array(
					'type'     => 'integer',
					'required' => true,
					'minimum'  => 0,
				),
				// As JSON text, kept exactly: decoding it in PHP would turn {} into [].
				'def'      => array(
					'type'     => 'string',
					'required' => true,
				),
			),
		)
	);
}

/** Every stored form: its id, revision, when it was stored, its definition (JSON text) and fingerprint. */
function seaforms_rest_list() {
	$out = array();
	foreach ( seaforms_form_ids() as $id ) {
		$form = seaforms_get_form( $id );
		if ( ! $form ) {
			continue;
		}
		$out[] = array(
			'id'       => $id,
			'revision' => (int) $form['revision'],
			'updated'  => (int) $form['updated'],
			'def'      => isset( $form['def'] ) && is_string( $form['def'] ) ? $form['def'] : null,
			'drawn'    => seaforms_drawn( $form['html'] ),
		);
	}
	return rest_ensure_response( $out );
}

/** Stores one form's page HTML, drawn by this plugin (build/draw.js) from its published revision. */
function seaforms_rest_save( WP_REST_Request $request ) {
	$id   = (string) $request['id'];
	$html = (string) $request['html'];
	$def  = (string) $request['def'];
	$read = strlen( $def ) <= SEAFORMS_MAX_HTML ? json_decode( $def, true ) : null;
	if ( ! is_array( $read ) || ! isset( $read['id'] ) || $read['id'] !== $id ) {
		return new WP_Error( 'seaforms_mismatch', __( 'The form and its id don\'t match.', 'seaforms' ), array( 'status' => 400 ) );
	}
	if ( strlen( $html ) > SEAFORMS_MAX_HTML || 0 !== strpos( $html, '<div data-sf-wordpress=""' ) ) {
		return new WP_Error( 'seaforms_html', __( 'That isn\'t a Seaforms form.', 'seaforms' ), array( 'status' => 400 ) );
	}
	$created = null === seaforms_get_form( $id );
	if ( ! seaforms_store_form( $id, $html, (int) $request['revision'], $def ) ) {
		return new WP_Error( 'seaforms_store', __( 'The form couldn\'t be saved.', 'seaforms' ), array( 'status' => 500 ) );
	}
	return rest_ensure_response(
		array(
			'id'       => $id,
			'revision' => (int) $request['revision'],
			'created'  => $created,
		)
	);
}
