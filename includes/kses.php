<?php
/**
 * The HTML a Seaforms form may hold: exactly the elements and attributes our renderer draws
 * (pageMarkup in @seaforms/react/page), for wp_kses() when a form is stored (store.php) and again
 * whenever one is printed (the block and the shortcode). Everything else is taken out: scripts, event
 * handlers, frames, and any address that isn't http, https or a data: picture.
 *
 * test/kses.test.ts draws every template and test form, runs each through this in WordPress (the
 * oldest we support and the newest), and fails if anything but the attributes' order changes: a
 * renderer change that draws a new element or attribute fails there first.
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

/**
 * Elements and their attributes, as wp_kses() takes them. Every element also takes the shared ones
 * (id, class, style, role, hidden, tabindex, title, data-* and the aria-* attributes we draw).
 *
 * @return array<string, array<string, bool>>
 */
function seaforms_allowed_html() {
	static $allowed = null;
	if ( null !== $allowed ) {
		return $allowed;
	}
	$shared = array( 'id', 'class', 'style', 'role', 'hidden', 'tabindex', 'title', 'data-*', 'aria-busy', 'aria-controls', 'aria-current', 'aria-describedby', 'aria-hidden', 'aria-invalid', 'aria-label', 'aria-labelledby', 'aria-live', 'aria-readonly', 'aria-required' );
	$own    = array(
		// The wrapper, the form root and nearly everything inside it.
		'div'      => array(),
		'span'     => array(),
		'p'        => array(),
		'h2'       => array(),
		'strong'   => array(),
		'br'       => array(),
		'kbd'      => array(),
		'hr'       => array(),
		'section'  => array(),
		'aside'    => array(),
		'ul'       => array(),
		'li'       => array(),
		'dl'       => array(),
		'dt'       => array(),
		'dd'       => array(),
		// Our stylesheet, the site's look, and the rules for visitors without JavaScript
		// (seaforms_without_noscript()).
		'style'    => array(),
		// The form itself; it posts to our server without JavaScript.
		'form'     => array( 'action', 'method', 'enctype' ),
		'fieldset' => array( 'disabled' ),
		'legend'   => array(),
		'label'    => array( 'for' ),
		'input'    => array( 'type', 'name', 'value', 'placeholder', 'required', 'disabled', 'readonly', 'checked', 'multiple', 'accept', 'min', 'max', 'step', 'maxlength', 'autocomplete', 'autocapitalize', 'inputmode', 'spellcheck' ),
		'select'   => array( 'name', 'required', 'disabled', 'multiple', 'autocomplete' ),
		'option'   => array( 'value', 'selected', 'disabled' ),
		'textarea' => array( 'name', 'placeholder', 'required', 'disabled', 'readonly', 'rows', 'maxlength', 'autocomplete', 'autocapitalize', 'spellcheck' ),
		'button'   => array( 'type', 'disabled' ),
		// Pictures on answers and between questions, and our badge's link.
		'img'      => array( 'src', 'alt', 'width', 'height', 'loading', 'decoding' ),
		'a'        => array( 'href', 'target', 'rel' ),
		// Our mark in the badge, and the few icons we draw.
		'svg'      => array( 'viewbox', 'width', 'height', 'focusable', 'overflow' ),
		'g'        => array( 'transform' ),
		'path'     => array( 'd', 'fill', 'stroke', 'stroke-width', 'stroke-linecap' ),
		'circle'   => array( 'cx', 'cy', 'r', 'fill', 'stroke', 'stroke-width' ),
	);
	$allowed = array();
	foreach ( $own as $element => $attributes ) {
		$allowed[ $element ] = array_fill_keys( array_merge( $shared, $attributes ), true );
	}
	return $allowed;
}

/**
 * The addresses a form may hold: our server's (https, or http on a developer's own machine) and
 * pictures given as data: (the format allows them; an image never runs one).
 *
 * @return string[]
 */
function seaforms_allowed_protocols() {
	return array( 'https', 'http', 'data' );
}

/**
 * The form's rules for visitors without JavaScript, in a stylesheet of their own rather than a
 * `<noscript>`: since WordPress 7.2, wp_kses() refuses `<noscript>` and everything after it, as it
 * can't know what's inside one. `@media (scripting: none)` applies them exactly when `<noscript>` would,
 * and our page script (src/wake.ts) puts the `<noscript>` back, as our renderer draws it, before it
 * takes the form over. Forms stored by an earlier version get the same on the way out.
 *
 * @param string $html A form's HTML, as our renderer draws it.
 * @return string
 */
function seaforms_without_noscript( $html ) {
	return preg_replace_callback(
		'#<noscript><style>([^<]*)</style></noscript>#',
		static function ( $m ) {
			return '<style data-sf-noscript="">@media (scripting:none){' . $m[1] . '}</style>';
		},
		$html
	);
}
