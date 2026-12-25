<?php
/**
 * Seaforms in wp-admin: a Seaforms page (the builder, for every form on the site) and the builder
 * over the page editor (opened from the Seaforms block). The builder ships in this plugin
 * (build/builder/) and is loaded from its own folder when someone opens it; it reaches our server
 * only through the plugin's relay (relay.php).
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

add_action( 'admin_menu', 'seaforms_admin_menu' );
add_action( 'admin_enqueue_scripts', 'seaforms_admin_assets' );
add_action( 'enqueue_block_editor_assets', 'seaforms_editor_assets' );

/** An address's origin: scheme, host and any port. */
function seaforms_origin( $url ) {
	$p = wp_parse_url( $url );
	if ( empty( $p['scheme'] ) || empty( $p['host'] ) ) {
		return null;
	}
	return strtolower( $p['scheme'] ) . '://' . strtolower( $p['host'] ) . ( isset( $p['port'] ) ? ':' . (int) $p['port'] : '' );
}

/** What the builder and the plugin's scripts know about this site and this person. */
function seaforms_builder_config() {
	$domains = array_values( array_unique( array_filter( array( seaforms_origin( home_url() ), seaforms_origin( site_url() ) ) ) ) );
	return array(
		// The builder, from this plugin's own folder (an ES module and its chunks, loaded when it opens).
		'builder'  => SEAFORMS_URL . 'build/builder/builder.js?ver=' . seaforms_asset_version( 'build/builder/builder.js' ),
		'api'      => seaforms_api_url(),
		'home'     => home_url( '/' ),
		'site'     => array(
			// This install's id, which a Seaforms sign-in is bound to (docs/auth.md §11): only for people
			// who may sign in here, never on a public page.
			'id'      => seaforms_may_sign_in() ? seaforms_site_id() : '',
			'name'    => wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ),
			'domains' => $domains,
		),
		// Whether this person may put forms on the site, and so sign in to Seaforms here (signin.php).
		'canSave'  => seaforms_may_sign_in(),
		'signedIn' => seaforms_signed_in( get_current_user_id() ),
	);
}

function seaforms_config_script( $handle ) {
	wp_add_inline_script( $handle, 'window.seaformsConfig = ' . wp_json_encode( seaforms_builder_config() ) . ';', 'before' );
}

/** Our mark (the porthole), for the admin menu: WordPress tints it to the colour scheme. */
function seaforms_menu_icon() {
	$svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="black" d="M3.85 13Q7.93 10 12 13T20.15 13A8.2 8.2 0 0 1 3.85 13Z"/><circle cx="12" cy="12" r="9.9" fill="none" stroke="black" stroke-width="4.3"/></svg>';
	return 'data:image/svg+xml;base64,' . base64_encode( $svg ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- an icon, as WordPress's menu wants it.
}

function seaforms_admin_menu() {
	add_menu_page( __( 'Seaforms', 'seaforms' ), __( 'Seaforms', 'seaforms' ), 'edit_posts', 'seaforms', 'seaforms_admin_page', seaforms_menu_icon(), 30 );
}

function seaforms_admin_page() {
	echo '<div id="seaforms-admin" class="seaforms-admin"><noscript>' . esc_html__( 'Seaforms needs JavaScript to build forms.', 'seaforms' ) . '</noscript></div>';
}

function seaforms_admin_assets( $hook ) {
	if ( 'toplevel_page_seaforms' !== $hook ) {
		return;
	}
	// The builder it opens runs on WordPress's React.
	wp_enqueue_script( 'seaforms-admin', SEAFORMS_URL . 'build/admin.js', array_merge( array( 'wp-api-fetch', 'seaforms-draw' ), seaforms_react_scripts() ), seaforms_asset_version( 'build/admin.js' ), true );
	seaforms_config_script( 'seaforms-admin' );
	wp_enqueue_style( 'seaforms-admin', SEAFORMS_URL . 'build/admin.css', array(), seaforms_asset_version( 'build/admin.css' ) );
}

/** The block's editor script gets the same settings, for the builder it opens over the editor. */
function seaforms_editor_assets() {
	seaforms_config_script( 'seaforms-block-editor' );
	wp_enqueue_style( 'seaforms-block-editor', SEAFORMS_URL . 'build/admin.css', array(), seaforms_asset_version( 'build/admin.css' ) );
}
