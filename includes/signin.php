<?php
/**
 * Each person's Seaforms sign-in on this site, kept by WordPress and never sent to the browser: the
 * builder's calls reach our server through the plugin's relay (relay.php), which adds it.
 *
 * It's a user option (so per site on a multisite network), sealed with XChaCha20-Poly1305 (libsodium,
 * which WordPress has carried since 5.2) under a key derived from wp-config's salts, and bound to this
 * site and this user: a value copied to another user or site opens to nothing. Only code running in
 * WordPress itself, or someone with its database and its salts, can open it, as with any secret a
 * plugin keeps (docs/wordpress.md).
 *
 * The sign-in code's device code stays here too, sealed the same way: the browser gets only the code
 * a person reads, so nobody can collect the token anywhere but through this site, for this user.
 *
 * Only people who may put forms on the site sign in (seaforms_may_sign_in). Someone who loses that,
 * or is removed, has their sign-in ended on our server too, as when the plugin is deleted.
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

/** The user options, each prefixed per site by WordPress's own table prefix. */
const SEAFORMS_SIGN_IN_OPTION = 'seaforms_sign_in';
const SEAFORMS_DEVICE_OPTION  = 'seaforms_device';

/** A sign-in code lasts 10 minutes on our server; it's kept here no longer. */
const SEAFORMS_DEVICE_SECONDS = 600;

/** At most this many sign-in codes per person in that time: each one costs from the site's shared allowance. */
const SEAFORMS_DEVICE_MAX = 5;

add_action( 'set_user_role', 'seaforms_role_changed' );
add_action( 'remove_user_role', 'seaforms_role_changed' );
add_action( 'delete_user', 'seaforms_user_gone' );
add_action( 'remove_user_from_blog', 'seaforms_user_gone' );
add_action( 'wpmu_delete_user', 'seaforms_user_gone_everywhere' );

/** Who may sign in to Seaforms here: whoever may put forms on the site (rest.php's bar). */
function seaforms_may_sign_in( $user_id = null ) {
	$user_id = null === $user_id ? get_current_user_id() : (int) $user_id;
	return $user_id > 0 && user_can( $user_id, 'edit_posts' ) && user_can( $user_id, 'unfiltered_html' );
}

/** The meta key for one of our user options on this site. */
function seaforms_user_key( $name ) {
	global $wpdb;
	return $wpdb->get_blog_prefix() . $name;
}

/** Whether this server can seal a sign-in (libsodium, native or WordPress's own copy). */
function seaforms_can_seal() {
	return function_exists( 'sodium_crypto_aead_xchacha20poly1305_ietf_encrypt' ) && defined( 'SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES' );
}

/** The sealing key: from wp-config's salts, for this use only. */
function seaforms_seal_key() {
	return hash_hmac( 'sha256', 'seaforms-sign-in-v1', wp_salt( 'secure_auth' ), true );
}

/** What a sealed value is bound to: what it is, this site's Seaforms id, its blog on a network, and the user. */
function seaforms_seal_context( $what, $user_id ) {
	return 'seaforms-' . $what . '|' . seaforms_site_id() . '|' . get_current_blog_id() . '|' . (int) $user_id;
}

function seaforms_seal( $plain, $what, $user_id ) {
	$nonce = random_bytes( SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES );
	$box   = sodium_crypto_aead_xchacha20poly1305_ietf_encrypt( $plain, seaforms_seal_context( $what, $user_id ), $nonce, seaforms_seal_key() );
	return 'v1.' . bin2hex( $nonce . $box );
}

/** The sealed value opened, or null if it isn't one of ours for this user here (or the salts changed). */
function seaforms_unseal( $sealed, $what, $user_id ) {
	if ( ! is_string( $sealed ) || 1 !== preg_match( '/^v1\.((?:[0-9a-f]{2})+)\z/', $sealed, $m ) || ! seaforms_can_seal() ) {
		return null;
	}
	$raw = hex2bin( $m[1] );
	$n   = SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES;
	if ( false === $raw || strlen( $raw ) <= $n ) {
		return null;
	}
	try {
		$plain = sodium_crypto_aead_xchacha20poly1305_ietf_decrypt( substr( $raw, $n ), seaforms_seal_context( $what, $user_id ), substr( $raw, 0, $n ), seaforms_seal_key() );
	} catch ( Exception $e ) {
		return null;
	}
	return is_string( $plain ) && '' !== $plain ? $plain : null;
}

/** This user's token on this site, or null. */
function seaforms_sign_in_token( $user_id ) {
	$user_id = (int) $user_id;
	if ( $user_id <= 0 ) {
		return null;
	}
	return seaforms_unseal( get_user_meta( $user_id, seaforms_user_key( SEAFORMS_SIGN_IN_OPTION ), true ), 'sign-in', $user_id );
}

/** Keeps a token for this user on this site. False if it can't be kept (and then it's ended). */
function seaforms_keep_sign_in( $user_id, $token ) {
	$user_id = (int) $user_id;
	if ( ! is_string( $token ) || '' === $token || strlen( $token ) > 4096 ) {
		return false;
	}
	$kept = $user_id > 0 && seaforms_can_seal() && false !== update_user_meta( $user_id, seaforms_user_key( SEAFORMS_SIGN_IN_OPTION ), seaforms_seal( $token, 'sign-in', $user_id ) );
	if ( ! $kept ) {
		seaforms_end_sign_in( $token );
	}
	return $kept;
}

/** Forgets this user's sign-in here (our server ended it, or it's being ended). */
function seaforms_forget_sign_in( $user_id ) {
	delete_user_meta( (int) $user_id, seaforms_user_key( SEAFORMS_SIGN_IN_OPTION ) );
}

/** Ends this user's sign-in here and on our server, and any sign-in code they were waiting on. */
function seaforms_sign_out( $user_id ) {
	$token = seaforms_sign_in_token( $user_id );
	seaforms_forget_sign_in( $user_id );
	seaforms_forget_device( $user_id );
	seaforms_end_sign_in( $token );
}

/** Whether this user is signed in to Seaforms on this site (as far as we know until our server says). */
function seaforms_signed_in( $user_id ) {
	return null !== seaforms_sign_in_token( $user_id );
}

/**
 * Whether this user may ask for another sign-in code now, counting this one. A handful in ten
 * minutes: enough to start again a few times, never enough to use up the site's shared allowance.
 */
function seaforms_device_allowed( $user_id ) {
	$key  = 'seaforms_codes_' . get_current_blog_id() . '_' . (int) $user_id;
	$used = get_transient( $key );
	$used = is_array( $used ) ? array_values( array_filter( $used, static fn( $t ) => is_int( $t ) && $t > time() - SEAFORMS_DEVICE_SECONDS ) ) : array();
	if ( count( $used ) >= SEAFORMS_DEVICE_MAX ) {
		return false;
	}
	$used[] = time();
	set_transient( $key, $used, SEAFORMS_DEVICE_SECONDS );
	return true;
}

/** Keeps the device code this user's sign-in code came with, sealed, until it's used or runs out. */
function seaforms_remember_device( $user_id, $device_code ) {
	update_user_meta(
		(int) $user_id,
		seaforms_user_key( SEAFORMS_DEVICE_OPTION ),
		array(
			'code'    => seaforms_seal( $device_code, 'device', $user_id ),
			'expires' => time() + SEAFORMS_DEVICE_SECONDS,
		)
	);
}

/** The device code this user is waiting on: the code, null for none, or false once it ran out. */
function seaforms_device_code( $user_id ) {
	$kept = get_user_meta( (int) $user_id, seaforms_user_key( SEAFORMS_DEVICE_OPTION ), true );
	if ( ! is_array( $kept ) || ! isset( $kept['code'], $kept['expires'] ) ) {
		return null;
	}
	if ( (int) $kept['expires'] < time() ) {
		seaforms_forget_device( $user_id );
		return false;
	}
	return seaforms_unseal( $kept['code'], 'device', $user_id );
}

function seaforms_forget_device( $user_id ) {
	delete_user_meta( (int) $user_id, seaforms_user_key( SEAFORMS_DEVICE_OPTION ) );
}

/** A role changed: someone who may no longer put forms on the site is signed out of Seaforms here. */
function seaforms_role_changed( $user_id ) {
	if ( ! seaforms_may_sign_in( $user_id ) && seaforms_signed_in( $user_id ) ) {
		seaforms_sign_out( $user_id );
	}
}

/** Someone deleted, or removed from this site: their sign-in here ends. */
function seaforms_user_gone( $user_id ) {
	seaforms_sign_out( $user_id );
}

/** Someone deleted from the whole network: their sign-in on each of its sites ends. */
function seaforms_user_gone_everywhere( $user_id ) {
	foreach ( array_keys( get_blogs_of_user( (int) $user_id, true ) ) as $blog ) {
		switch_to_blog( (int) $blog );
		seaforms_sign_out( $user_id );
		restore_current_blog();
	}
}
