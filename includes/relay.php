<?php
/**
 * The builder's way to our server. The builder runs in wp-admin from this plugin's own files, and
 * every call it makes to Seaforms comes here first: WordPress checks the person (its cookie sign-in
 * and REST nonce, so another site can't make their browser call it), and PHP sends the call on to our
 * API with their own Seaforms sign-in (signin.php), which never reaches the browser.
 *
 *   GET|POST|PUT|PATCH|DELETE seaforms/v1/relay?to=<path>
 *
 * Only our API's own paths (`/v1/…`, and the device flow's two calls), only to our API's one host
 * (api.php), never following a redirect, with a short list of headers each way. Only people who may
 * put forms on the site (signin.php), signed in to wp-admin in their browser: never an application
 * password or another REST sign-in, which were given for WordPress's content, not for the Seaforms
 * account behind it. Always with their own sign-in only. The answer is our API's, as it sent it
 * (status, JSON body, and its ETag and Retry-After), marked `Seaforms-Relay: 1` so the builder can
 * tell it from WordPress's own errors.
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'seaforms_relay_route' );
add_filter( 'rest_pre_serve_request', 'seaforms_relay_serve', 10, 3 );

/** The builder's sign-in client (api.md §7.3). */
const SEAFORMS_CLIENT_ID = 'seaforms-wordpress';

/** The most a call may send (a large form's draft is well under 1 MB). */
const SEAFORMS_RELAY_MAX_BODY = 4194304;

/** An answer from our API (or the relay itself), sent on as it is: see seaforms_relay_serve(). */
final class Seaforms_Relayed extends WP_REST_Response {}

function seaforms_relay_route() {
	register_rest_route(
		'seaforms/v1',
		'/relay',
		array(
			'methods'             => array( 'GET', 'POST', 'PUT', 'PATCH', 'DELETE' ),
			'callback'            => 'seaforms_relay',
			'permission_callback' => 'seaforms_relay_allowed',
		)
	);
}

/**
 * Whether this call may use the relay: someone who may put forms on the site, signed in to wp-admin
 * with WordPress's cookie and its REST nonce (which WordPress has checked by now: without it the
 * caller counts as signed out). An application password carries no nonce.
 */
function seaforms_relay_allowed( WP_REST_Request $request ) {
	if ( did_action( 'application_password_did_authenticate' ) ) {
		return false;
	}
	$nonce = $request->get_header( 'X-WP-Nonce' );
	return is_string( $nonce ) && false !== wp_verify_nonce( $nonce, 'wp_rest' ) && seaforms_may_sign_in();
}

/**
 * Whether `to` is one of our API's own paths: `/v1/` and plain segments, an optional plain query, and
 * nothing that could step out of `/v1` once decoded. (`\z`: a final newline is never "the end".)
 */
function seaforms_relay_path_ok( $to ) {
	if ( ! is_string( $to ) || strlen( $to ) > 2048 ) {
		return false;
	}
	$parts = explode( '?', $to, 2 );
	if ( 1 !== preg_match( '#^/v1(?:/[A-Za-z0-9._~%-]+)+\z#', $parts[0] ) ) {
		return false;
	}
	if ( 1 === preg_match( '#\.\.|//|\\\\|[\x00-\x20\x7f]#', rawurldecode( $parts[0] ) ) ) {
		return false;
	}
	return ! isset( $parts[1] ) || 1 === preg_match( '#^[A-Za-z0-9._~%&=+,:-]*\z#', $parts[1] );
}

/** A header value fit to pass on: one line, not too long. */
function seaforms_header_value( $value, $max = 200 ) {
	return is_string( $value ) && '' !== $value && strlen( $value ) <= $max && 1 !== preg_match( '/[\x00-\x1f\x7f]/', $value ) ? $value : null;
}

/** An answer to send on as it is, with only the headers the builder reads. */
function seaforms_relayed( $status, $body, $type = 'application/json', $headers = array() ) {
	$type = 1 === preg_match( '#^application/(?:json|problem\+json|x-ndjson)(?:;\s*charset=utf-8)?\z#i', (string) $type ) ? $type : 'application/json';
	$out  = array(
		'Content-Type'   => $type,
		'Cache-Control'  => 'no-store',
		'Seaforms-Relay' => '1',
	);
	foreach ( array( 'ETag', 'Retry-After' ) as $name ) {
		$value = isset( $headers[ $name ] ) ? seaforms_header_value( $headers[ $name ] ) : null;
		if ( null !== $value ) {
			$out[ $name ] = $value;
		}
	}
	return new Seaforms_Relayed( (string) $body, (int) $status, $out );
}

/** Our API's answer, sent on. */
function seaforms_relayed_response( $response ) {
	return seaforms_relayed(
		wp_remote_retrieve_response_code( $response ),
		wp_remote_retrieve_body( $response ),
		wp_remote_retrieve_header( $response, 'content-type' ),
		array(
			'ETag'        => wp_remote_retrieve_header( $response, 'etag' ),
			'Retry-After' => wp_remote_retrieve_header( $response, 'retry-after' ),
		)
	);
}

/** A problem the relay answers itself, in our API's shape (api.md §2.5). */
function seaforms_relay_problem( $status, $code, $detail ) {
	return seaforms_relayed( $status, wp_json_encode( array( 'code' => $code, 'detail' => $detail ) ) );
}

/** An answer to the device flow the relay gives itself, in OAuth's shape (RFC 8628). */
function seaforms_relay_oauth( $status, $error, $description = null ) {
	return seaforms_relayed( $status, wp_json_encode( array( 'error' => $error ) + ( null === $description ? array() : array( 'error_description' => $description ) ) ) );
}

function seaforms_relay( WP_REST_Request $request ) {
	// From the address only: a JSON body's own `to` would win among the request's merged parameters.
	$query  = $request->get_query_params();
	$to     = isset( $query['to'] ) && is_string( $query['to'] ) ? $query['to'] : '';
	$method = $request->get_method();
	$user   = get_current_user_id();

	if ( 'POST' === $method && '/oauth/device' === $to ) {
		return seaforms_relay_device_code( $user );
	}
	if ( 'POST' === $method && '/oauth/token' === $to ) {
		return seaforms_relay_device_token( $user );
	}
	if ( 'POST' === $method && '/v1/sign-out' === $to ) {
		seaforms_sign_out( $user );
		return seaforms_relayed( 204, '' );
	}
	if ( ! seaforms_relay_path_ok( $to ) ) {
		return seaforms_relay_problem( 400, 'bad_request', __( 'That isn\'t a Seaforms call.', 'seaforms' ) );
	}
	$token = seaforms_sign_in_token( $user );
	if ( null === $token ) {
		return seaforms_relay_problem( 401, 'unauthorized', __( 'Sign in to Seaforms again.', 'seaforms' ) );
	}

	$headers = array( 'Authorization' => 'Bearer ' . $token );
	$type    = seaforms_header_value( $request->get_header( 'content-type' ) );
	if ( null !== $type && 1 === preg_match( '#^application/json(?:;\s*charset=utf-8)?\z#i', $type ) ) {
		$headers['Content-Type'] = 'application/json';
	}
	foreach ( array( 'If-Match', 'Idempotency-Key' ) as $name ) {
		$value = seaforms_header_value( $request->get_header( $name ) );
		if ( null !== $value ) {
			$headers[ $name ] = $value;
		}
	}
	$body = 'GET' === $method ? null : $request->get_body();
	if ( is_string( $body ) && strlen( $body ) > SEAFORMS_RELAY_MAX_BODY ) {
		return seaforms_relay_problem( 413, 'too_large', __( 'That\'s too much to send at once.', 'seaforms' ) );
	}

	// Ask AI and drafts from a description take their time; everything else is quick.
	$response = seaforms_api_request( $method, $to, $headers, '' === $body ? null : $body, 0 === strpos( $to, '/v1/ai/' ) ? 120 : 30 );
	if ( is_wp_error( $response ) ) {
		return seaforms_relay_problem( 502, 'network', __( 'This site couldn\'t reach Seaforms. Try again, or ask your host whether WordPress may connect to api.seaforms.io.', 'seaforms' ) );
	}
	// Our server ended this sign-in (expired, or signed out elsewhere): it's forgotten here too.
	if ( 401 === wp_remote_retrieve_response_code( $response ) ) {
		seaforms_forget_sign_in( $user );
	}
	return seaforms_relayed_response( $response );
}

/**
 * The device flow's first call: a code for this person, asked for with this site's own address and
 * id, and the WordPress user asking, all set here, never by the browser. Our server binds the sign-in
 * to this install's id, so it acts for this site's Seaforms site only, and the approval page names
 * the address and the user (docs/auth.md §11). The device code stays here, sealed for them; the
 * builder gets only the code to show and the page to approve it on.
 */
function seaforms_relay_device_code( $user ) {
	if ( ! seaforms_can_seal() ) {
		return seaforms_relay_oauth( 501, 'server_error', __( 'This server can\'t keep a sign-in safely (PHP\'s sodium is missing).', 'seaforms' ) );
	}
	if ( ! seaforms_device_allowed( $user ) ) {
		return seaforms_relay_oauth( 429, 'slow_down', __( 'Too many sign-ins from here just now. Try again in a few minutes.', 'seaforms' ) );
	}
	$headers = array(
		'Content-Type'     => 'application/json',
		'Seaforms-Site-Id' => seaforms_site_id(),
	);
	$site    = seaforms_origin( home_url() );
	if ( $site ) {
		$headers['Seaforms-Site'] = $site;
	}
	$asker = get_userdata( $user );
	if ( $asker && is_string( $asker->user_login ) && '' !== $asker->user_login ) {
		// The login, which a person can't change themselves (a display name they can).
		$headers['Seaforms-Requested-By'] = substr( $asker->user_login, 0, 60 );
	}
	$response = seaforms_api_request( 'POST', '/oauth/device', $headers, wp_json_encode( array( 'client_id' => SEAFORMS_CLIENT_ID ) ), 15 );
	if ( is_wp_error( $response ) ) {
		return seaforms_relay_oauth( 503, 'temporarily_unavailable' );
	}
	$said = json_decode( wp_remote_retrieve_body( $response ), true );
	if ( 200 !== wp_remote_retrieve_response_code( $response ) || ! is_array( $said ) || ! isset( $said['device_code'] ) || ! is_string( $said['device_code'] ) ) {
		return seaforms_relayed_response( $response );
	}
	seaforms_remember_device( $user, $said['device_code'] );
	$shown = array();
	foreach ( array( 'user_code', 'verification_uri', 'verification_uri_complete', 'expires_in', 'interval' ) as $name ) {
		if ( isset( $said[ $name ] ) && ( is_string( $said[ $name ] ) || is_int( $said[ $name ] ) ) ) {
			$shown[ $name ] = $said[ $name ];
		}
	}
	return seaforms_relayed( 200, wp_json_encode( $shown ) );
}

/**
 * The device flow's polling, for the code this person asked for (kept here: the builder sends none).
 * Once it's approved, the token is kept for them and the builder hears only that they're signed in.
 */
function seaforms_relay_device_token( $user ) {
	$code = seaforms_device_code( $user );
	if ( false === $code ) {
		return seaforms_relay_oauth( 400, 'expired_token' );
	}
	if ( null === $code ) {
		return seaforms_relay_oauth( 400, 'invalid_grant', __( 'That sign-in wasn\'t started here. Start again.', 'seaforms' ) );
	}
	$response = seaforms_api_request(
		'POST',
		'/oauth/token',
		array( 'Content-Type' => 'application/json' ),
		wp_json_encode(
			array(
				'grant_type'  => 'urn:ietf:params:oauth:grant-type:device_code',
				'device_code' => $code,
				'client_id'   => SEAFORMS_CLIENT_ID,
			)
		),
		15
	);
	if ( is_wp_error( $response ) ) {
		return seaforms_relay_oauth( 503, 'temporarily_unavailable' );
	}
	$status = wp_remote_retrieve_response_code( $response );
	$said   = json_decode( wp_remote_retrieve_body( $response ), true );
	if ( 200 === $status ) {
		seaforms_forget_device( $user );
		$token = is_array( $said ) && isset( $said['access_token'] ) && is_string( $said['access_token'] ) ? $said['access_token'] : '';
		if ( ! seaforms_keep_sign_in( $user, $token ) ) {
			return seaforms_relay_oauth( 500, 'server_error', __( 'WordPress couldn\'t keep the sign-in. Try again.', 'seaforms' ) );
		}
		return seaforms_relayed( 200, wp_json_encode( array( 'signed_in' => true ) ) );
	}
	// Refused, expired or used: the code is no good any more.
	$error = is_array( $said ) && isset( $said['error'] ) ? $said['error'] : '';
	if ( in_array( $error, array( 'access_denied', 'expired_token', 'invalid_grant' ), true ) ) {
		seaforms_forget_device( $user );
	}
	return seaforms_relayed_response( $response );
}

/**
 * Serves a relayed answer as our API sent it: its JSON as text, never decoded and encoded again (PHP
 * would turn `{}` into `[]`). WordPress has already sent its status and headers.
 *
 * @param bool             $served  Whether something else served it already.
 * @param WP_HTTP_Response $result  The answer.
 * @param WP_REST_Request  $request The call.
 */
function seaforms_relay_serve( $served, $result, $request ) {
	if ( $served || ! $result instanceof Seaforms_Relayed ) {
		return $served;
	}
	if ( 204 !== $result->get_status() && 'HEAD' !== $request->get_method() ) {
		echo $result->get_data(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- our API's JSON, served as application/json with nosniff, never as HTML.
	}
	return true;
}
