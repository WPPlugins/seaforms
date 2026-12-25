<?php
/**
 * Plugin Name:       Seaforms
 * Plugin URI:        https://seaforms.io/platforms/wordpress/
 * Description:       Forms drawn right into your pages, in your theme's own look: steps, logic, payments and bookings.
 * Version:           0.1.6
 * Requires at least: 6.6
 * Requires PHP:      7.4
 * Author:            Seaforms
 * Author URI:        https://seaforms.io
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       seaforms
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

define( 'SEAFORMS_VERSION', '0.1.6' );
define( 'SEAFORMS_DIR', __DIR__ );
define( 'SEAFORMS_URL', plugin_dir_url( __FILE__ ) );

require_once SEAFORMS_DIR . '/includes/kses.php';
require_once SEAFORMS_DIR . '/includes/store.php';
require_once SEAFORMS_DIR . '/includes/render.php';
require_once SEAFORMS_DIR . '/includes/rest.php';
require_once SEAFORMS_DIR . '/includes/api.php';
require_once SEAFORMS_DIR . '/includes/signin.php';
require_once SEAFORMS_DIR . '/includes/relay.php';
require_once SEAFORMS_DIR . '/includes/admin.php';
require_once SEAFORMS_DIR . '/includes/cache.php';
if ( file_exists( SEAFORMS_DIR . '/includes/updates.php' ) ) {
	require_once SEAFORMS_DIR . '/includes/updates.php';   // left out of the WordPress.org copy
}

add_action( 'init', 'seaforms_init' );

/** The scripts, the block and the shortcode. */
function seaforms_init() {
	// Wakes the forms on a page (hydration: React takes over the HTML that's already there), on
	// WordPress's own React (scripts/wp-react.ts), which it prints in the footer, before this.
	wp_register_script(
		'seaforms-wake',
		SEAFORMS_URL . 'build/wake.js',
		seaforms_react_scripts(),
		seaforms_asset_version( 'build/wake.js' ),
		array(
			'in_footer' => true,
			'strategy'  => 'defer',
		)
	);
	// Draws a form's page HTML in wp-admin, with the same renderer the page script wakes it with.
	wp_register_script( 'seaforms-draw', SEAFORMS_URL . 'build/draw.js', array(), seaforms_asset_version( 'build/draw.js' ), true );
	wp_register_script(
		'seaforms-block-editor',
		SEAFORMS_URL . 'build/editor.js',
		// WordPress's React for the builder it opens over the editor, as on the admin page.
		array_merge( array( 'wp-blocks', 'wp-element', 'wp-block-editor', 'wp-components', 'wp-server-side-render', 'wp-i18n', 'wp-data', 'wp-api-fetch', 'wp-notices', 'seaforms-draw' ), seaforms_react_scripts() ),
		seaforms_asset_version( 'build/editor.js' ),
		true
	);
	register_block_type( SEAFORMS_DIR . '/blocks/form' );
	add_shortcode( 'seaforms', 'seaforms_shortcode' );
}

/**
 * WordPress's React, which the page script and the builder run on (they never carry their own):
 * registered by WordPress since 6.6.
 */
function seaforms_react_scripts() {
	return array( 'react', 'react-dom', 'react-jsx-runtime' );
}

/** Built files change name-free between releases, so their version follows their contents. */
function seaforms_asset_version( $file ) {
	$path = SEAFORMS_DIR . '/' . $file;
	return file_exists( $path ) ? substr( md5_file( $path ), 0, 10 ) : SEAFORMS_VERSION;
}
