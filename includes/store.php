<?php
/**
 * The forms on this site, as they go onto pages: for each form, the HTML our panel drew for its
 * published revision (our styles, the site's look, the form root with its definition), and that
 * definition. WordPress prints the HTML; nothing is fetched from Seaforms to show a page. One option
 * per form and an index of them, none autoloaded.
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

/** The most HTML one form may store (a large form with every question type is well under 200 KB). */
const SEAFORMS_MAX_HTML = 1048576;

/** A form's id: ours (`frm_…`) or a template's slug. */
function seaforms_valid_id( $id ) {
	return is_string( $id ) && 1 === preg_match( '/^[a-z0-9][a-z0-9_-]{0,63}$/', $id );
}

function seaforms_option_name( $id ) {
	return 'seaforms_form_' . $id;
}

/** This site's own id for Seaforms: made once, never changes (unlike its address). */
function seaforms_site_id() {
	$id = get_option( 'seaforms_site_id' );
	if ( ! is_string( $id ) || '' === $id ) {
		$id = wp_generate_uuid4();
		update_option( 'seaforms_site_id', $id, false );
	}
	return $id;
}

/**
 * The stored form, or null.
 *
 * @return array{html: string, def: string|null, revision: int, updated: int}|null
 */
function seaforms_get_form( $id ) {
	if ( ! seaforms_valid_id( $id ) ) {
		return null;
	}
	$form = get_option( seaforms_option_name( $id ), null );
	return is_array( $form ) && isset( $form['html'] ) && is_string( $form['html'] ) ? $form : null;
}

/** The ids of every stored form. */
function seaforms_form_ids() {
	$ids = get_option( 'seaforms_forms', array() );
	return is_array( $ids ) ? array_values( array_filter( $ids, 'seaforms_valid_id' ) ) : array();
}

/**
 * Stores a form. Callers check who may do this: only people allowed unfiltered HTML may send it (see
 * rest.php). It's kept with only what our renderer draws (kses.php), and printed through the same again.
 *
 * @param string     $id       The form's id.
 * @param string     $html     Its page HTML.
 * @param int        $revision The published revision it was drawn from.
 * @param string|null $def     That revision's definition, as JSON text.
 */
function seaforms_store_form( $id, $html, $revision, $def = null ) {
	if ( ! seaforms_valid_id( $id ) || ! is_string( $html ) || '' === $html || strlen( $html ) > SEAFORMS_MAX_HTML ) {
		return false;
	}
	$html = wp_kses( seaforms_without_noscript( $html ), seaforms_allowed_html(), seaforms_allowed_protocols() );
	$form = array(
		'html'     => $html,
		'def'      => is_string( $def ) ? $def : null,
		'revision' => (int) $revision,
		'updated'  => time(),
	);
	update_option( seaforms_option_name( $id ), $form, false );
	$ids = seaforms_form_ids();
	if ( ! in_array( $id, $ids, true ) ) {
		$ids[] = $id;
		update_option( 'seaforms_forms', $ids, false );
	}
	seaforms_purge_caches();   // the pages showing it change too
	return true;
}

/** The fingerprint a stored form was drawn with (the panel offers a redraw when ours has moved on). */
function seaforms_drawn( $html ) {
	return 1 === preg_match( '/data-sf-drawn="([a-z0-9]{1,16})"/', $html, $m ) ? $m[1] : null;
}
