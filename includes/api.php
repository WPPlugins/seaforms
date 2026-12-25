<?php
/**
 * Our server, from PHP: its address, and the one way this plugin calls it (the builder's relay, and
 * ending sign-ins). Server to server, to one host, never following a redirect.
 *
 * @package Seaforms
 */

defined( 'ABSPATH' ) || exit;

/** Our server, which each form and the relay call (wp-config's SEAFORMS_API while developing). */
function seaforms_api_url() {
	return defined( 'SEAFORMS_API' ) ? untrailingslashit( (string) SEAFORMS_API ) : 'https://api.seaforms.io';
}

/** The most a call may receive. */
const SEAFORMS_API_MAX_RESPONSE = 16777216;

/**
 * One call to our server.
 *
 * @param string      $method  The HTTP method.
 * @param string      $path    Our API's own path (callers check it), with any query.
 * @param array       $headers Headers to send.
 * @param string|null $body    What to send.
 * @param int         $timeout Seconds to wait.
 * @return array|WP_Error What WordPress's HTTP client answers.
 */
function seaforms_api_request( $method, $path, $headers, $body, $timeout ) {
	return wp_remote_request(
		seaforms_api_url() . $path,
		array(
			'method'              => $method,
			'headers'             => $headers,
			'body'                => $body,
			'timeout'             => $timeout,
			'redirection'         => 0,
			// Our own host online; wp-config's SEAFORMS_API may be this machine while developing.
			'reject_unsafe_urls'  => ! defined( 'SEAFORMS_API' ),
			'limit_response_size' => SEAFORMS_API_MAX_RESPONSE,
		)
	);
}

/** Ends a sign-in on our server (best effort: it ends by itself after 30 days unused anyway). */
function seaforms_end_sign_in( $token ) {
	if ( is_string( $token ) && '' !== $token ) {
		seaforms_api_request( 'POST', '/v1/sign-out', array( 'Authorization' => 'Bearer ' . $token ), null, 10 );
	}
}
