<?php
/**
 * Deleting the plugin: on every site it ran on (each site of a network), its stored forms, their
 * index, the site's Seaforms id, and everyone's Seaforms sign-in there, each ended on our server too.
 * The forms themselves, and every answer, stay in the Seaforms account.
 *
 * @package Seaforms
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

require_once __DIR__ . '/includes/store.php';
require_once __DIR__ . '/includes/api.php';
require_once __DIR__ . '/includes/signin.php';

/** This site's part: sign-ins first (opening one needs the site's id), then the forms and the id. */
function seaforms_uninstall_site() {
	global $wpdb;
	$key = $wpdb->get_blog_prefix() . SEAFORMS_SIGN_IN_OPTION;
	// Everyone with a sign-in here, members of the site or not (blog_id 0). Once, while the plugin is deleted.
	$users = get_users( array( 'blog_id' => 0, 'meta_key' => $key, 'fields' => 'ID' ) ); // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key -- once, on deleting the plugin.
	foreach ( $users as $user ) {
		seaforms_end_sign_in( seaforms_sign_in_token( (int) $user ) );
	}
	delete_metadata( 'user', 0, $key, '', true );
	delete_metadata( 'user', 0, $wpdb->get_blog_prefix() . SEAFORMS_DEVICE_OPTION, '', true );

	foreach ( seaforms_form_ids() as $id ) {
		delete_option( seaforms_option_name( $id ) );
	}
	delete_option( 'seaforms_forms' );
	delete_option( 'seaforms_site_id' );
}

if ( is_multisite() ) {
	foreach ( get_sites( array( 'fields' => 'ids', 'number' => 0 ) ) as $seaforms_blog ) {
		switch_to_blog( (int) $seaforms_blog );
		seaforms_uninstall_site();
		restore_current_blog();
	}
} else {
	seaforms_uninstall_site();
}
