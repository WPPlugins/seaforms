<?php
/**
 * When a form changes, the pages showing it change too, so the common page caches are cleared,
 * each through its own documented call and only when that plugin is active:
 * WP Rocket, W3 Total Cache, WP Super Cache, LiteSpeed Cache, WP Fastest Cache and SiteGround
 * Optimizer. Forms change rarely (Update page in the builder), so the whole cache goes.
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

/** Clears the page caches we know of. Returns the ones it cleared (for the tests). */
function seaforms_purge_caches() {
	$cleared = array();
	if ( function_exists( 'rocket_clean_domain' ) ) {
		rocket_clean_domain();
		$cleared[] = 'wp-rocket';
	}
	if ( function_exists( 'w3tc_flush_all' ) ) {
		w3tc_flush_all();
		$cleared[] = 'w3-total-cache';
	}
	if ( function_exists( 'wp_cache_clear_cache' ) ) {
		wp_cache_clear_cache();
		$cleared[] = 'wp-super-cache';
	}
	if ( has_action( 'litespeed_purge_all' ) ) {
		do_action( 'litespeed_purge_all' ); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- LiteSpeed Cache's own documented hook, called by its name.
		$cleared[] = 'litespeed-cache';
	}
	if ( function_exists( 'wpfc_clear_all_cache' ) ) {
		wpfc_clear_all_cache( true );
		$cleared[] = 'wp-fastest-cache';
	}
	if ( function_exists( 'sg_cachepress_purge_cache' ) ) {
		sg_cachepress_purge_cache();
		$cleared[] = 'siteground-optimizer';
	}
	/** After the caches are cleared: for anything else a site uses (a CDN, a host's own cache). */
	do_action( 'seaforms_caches_purged', $cleared );
	return $cleared;
}
