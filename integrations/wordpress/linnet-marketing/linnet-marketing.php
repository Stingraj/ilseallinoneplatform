<?php
/**
 * Plugin Name:       Linnet Marketing
 * Description:       Shows your sign-up forms, follows visits that start in one of your emails, and reports WooCommerce baskets for reminders.
 * Version:           1.0.0
 * Requires at least: 6.3
 * Requires PHP:      7.4
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       linnet-marketing
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const LINNET_OPTION = 'linnet_marketing';

/** The saved settings, always complete. */
function linnet_settings() {
	$saved = get_option( LINNET_OPTION, array() );
	return array_merge(
		array(
			'url'     => '',
			'key'     => '',
			'consent' => 'wait',
			'carts'   => 1,
		),
		is_array( $saved ) ? $saved : array()
	);
}

/** Cleans what is typed on the settings page. Only an https address (or localhost, for testing) is accepted. */
function linnet_clean_settings( $input ) {
	$input = is_array( $input ) ? $input : array();
	$url   = untrailingslashit( esc_url_raw( trim( (string) ( $input['url'] ?? '' ) ), array( 'https', 'http' ) ) );
	$host  = wp_parse_url( $url, PHP_URL_HOST );
	if ( '' !== $url && ( ! $host || ( 0 !== strpos( $url, 'https://' ) && ! in_array( $host, array( 'localhost', '127.0.0.1' ), true ) ) ) ) {
		add_settings_error( LINNET_OPTION, 'url', __( 'The address must start with https://', 'linnet-marketing' ) );
		$url = linnet_settings()['url'];
	}
	return array(
		'url'     => $url,
		'key'     => preg_replace( '/[^A-Za-z0-9_-]/', '', (string) ( $input['key'] ?? '' ) ),
		'consent' => ( $input['consent'] ?? 'wait' ) === 'always' ? 'always' : 'wait',
		'carts'   => empty( $input['carts'] ) ? 0 : 1,
	);
}

add_action(
	'admin_init',
	function () {
		register_setting(
			'linnet_marketing',
			LINNET_OPTION,
			array(
				'type'              => 'array',
				'sanitize_callback' => 'linnet_clean_settings',
				'show_in_rest'      => false,
			)
		);
	}
);

add_action(
	'admin_menu',
	function () {
		add_options_page( __( 'Marketing', 'linnet-marketing' ), __( 'Marketing', 'linnet-marketing' ), 'manage_options', 'linnet-marketing', 'linnet_settings_page' );
	}
);

function linnet_settings_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$s = linnet_settings();
	?>
	<div class="wrap">
		<h1><?php esc_html_e( 'Marketing', 'linnet-marketing' ); ?></h1>
		<form action="options.php" method="post">
			<?php settings_fields( 'linnet_marketing' ); ?>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="linnet-url"><?php esc_html_e( 'Address of your studio', 'linnet-marketing' ); ?></label></th>
					<td><input class="regular-text" id="linnet-url" type="url" name="<?php echo esc_attr( LINNET_OPTION ); ?>[url]" value="<?php echo esc_attr( $s['url'] ); ?>" placeholder="https://"></td>
				</tr>
				<tr>
					<th scope="row"><label for="linnet-key"><?php esc_html_e( 'Tracking key', 'linnet-marketing' ); ?></label></th>
					<td>
						<input class="regular-text" id="linnet-key" name="<?php echo esc_attr( LINNET_OPTION ); ?>[key]" value="<?php echo esc_attr( $s['key'] ); ?>">
						<p class="description"><?php esc_html_e( 'From Developers, On your website: the text after data-key. Leave it empty to show forms only.', 'linnet-marketing' ); ?></p>
					</td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Cookie consent', 'linnet-marketing' ); ?></th>
					<td><fieldset>
						<legend class="screen-reader-text"><?php esc_html_e( 'Cookie consent', 'linnet-marketing' ); ?></legend>
						<label><input type="radio" name="<?php echo esc_attr( LINNET_OPTION ); ?>[consent]" value="wait" <?php checked( $s['consent'], 'wait' ); ?>> <?php esc_html_e( 'Wait until the cookie banner says yes', 'linnet-marketing' ); ?></label><br>
						<label><input type="radio" name="<?php echo esc_attr( LINNET_OPTION ); ?>[consent]" value="always" <?php checked( $s['consent'], 'always' ); ?>> <?php esc_html_e( 'Start right away', 'linnet-marketing' ); ?></label>
						<p class="description"><?php esc_html_e( 'Banners that support the WP Consent API are understood. Any other banner can call mk.consent(true).', 'linnet-marketing' ); ?></p>
					</fieldset></td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'WooCommerce', 'linnet-marketing' ); ?></th>
					<td><label><input type="checkbox" name="<?php echo esc_attr( LINNET_OPTION ); ?>[carts]" value="1" <?php checked( $s['carts'], 1 ); ?>> <?php esc_html_e( 'Report baskets, so the “Abandoned cart” journey can remind people', 'linnet-marketing' ); ?></label></td>
				</tr>
			</table>
			<?php submit_button(); ?>
		</form>
		<p><?php echo wp_kses_post( __( 'To show a form, add the block “Marketing form”, or write <code>[linnet_form id="your-form"]</code>. The id is the last part of the form’s address.', 'linnet-marketing' ) ); ?></p>
	</div>
	<?php
}

/* ── Forms ───────────────────────────────────────────────────────────────────────────────────────── */

function linnet_form_html( $attributes ) {
	$attributes = shortcode_atts( array( 'id' => '' ), is_array( $attributes ) ? $attributes : array(), 'linnet_form' );
	$id         = (string) $attributes['id'];
	$url        = linnet_settings()['url'];
	if ( '' === $url || ! preg_match( '/^[a-z0-9-]{4,60}$/i', $id ) ) {
		return current_user_can( 'edit_posts' ) ? '<p><em>' . esc_html__( 'This form is not shown: check its id, and the address under Settings, Marketing.', 'linnet-marketing' ) . '</em></p>' : '';
	}
	// phpcs:ignore WordPress.WP.EnqueuedResources.NonEnqueuedScript -- the script puts the form where its own tag stands.
	return '<script async src="' . esc_url( $url . '/marketing/embed.js' ) . '" data-form="' . esc_attr( $id ) . '"></script>';
}

add_action(
	'init',
	function () {
		add_shortcode( 'linnet_form', 'linnet_form_html' );
		wp_register_script( 'linnet-form-block', plugins_url( 'block.js', __FILE__ ), array( 'wp-blocks', 'wp-block-editor', 'wp-components', 'wp-element', 'wp-i18n' ), '1.0.0', true );
		register_block_type(
			'linnet/form',
			array(
				'api_version'     => 3,
				'title'           => __( 'Marketing form', 'linnet-marketing' ),
				'category'        => 'widgets',
				'icon'            => 'email',
				'attributes'      => array(
					'id' => array(
						'type'    => 'string',
						'default' => '',
					),
				),
				'supports'        => array( 'html' => false ),
				'editor_script'   => 'linnet-form-block',
				'render_callback' => 'linnet_form_html',
			)
		);
	}
);

/* ── Visits and baskets ──────────────────────────────────────────────────────────────────────────── */

/** What is in the WooCommerce basket, in the shape the platform expects. Null when there is nothing to report. */
function linnet_cart() {
	if ( ! function_exists( 'WC' ) || ! WC()->cart || ! WC()->session || WC()->cart->is_empty() ) {
		return null;
	}
	$items = array();
	foreach ( WC()->cart->get_cart() as $line ) {
		$product = $line['data'];
		$items[] = array(
			'product_id' => (string) $line['product_id'],
			'title'      => wp_strip_all_tags( $product->get_name() ),
			'quantity'   => (int) $line['quantity'],
			'price'      => (float) wc_get_price_to_display( $product ),
		);
	}
	return array(
		// The session id itself would let someone take over the basket, so only a hash of it leaves the shop.
		'id'       => 'woo-' . substr( hash_hmac( 'sha256', (string) WC()->session->get_customer_id(), wp_salt() ), 0, 32 ),
		'total'    => (float) WC()->cart->get_total( 'edit' ),
		'currency' => get_woocommerce_currency(),
		'url'      => wc_get_cart_url(),
		'items'    => array_slice( $items, 0, 50 ),
	);
}

add_action(
	'wp_enqueue_scripts',
	function () {
		$s = linnet_settings();
		if ( '' === $s['url'] || '' === $s['key'] ) {
			return;
		}
		// phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion -- the platform decides how long it is cached.
		wp_enqueue_script( 'linnet-track', $s['url'] . '/marketing/track.js', array(), null, array( 'in_footer' => true ) );
		if ( 'wait' === $s['consent'] ) {
			wp_add_inline_script( 'linnet-track', "(function(){function ask(){if(window.mk&&typeof wp_has_consent==='function'&&wp_has_consent('marketing'))mk.consent(true)}ask();document.addEventListener('wp_listen_for_consent_change',function(e){var c=e.detail||{};if('marketing' in c&&window.mk)mk.consent(c.marketing==='allow')})})();" );
		}
		$reports = $s['carts'] && function_exists( 'is_cart' ) && ( is_cart() || ( is_checkout() && ! is_order_received_page() ) );
		$cart    = $reports ? linnet_cart() : null;
		if ( $cart ) {
			// JSON_HEX_* keeps a product name from ending the script.
			wp_add_inline_script( 'linnet-track', 'window.mk&&mk.cart(' . wp_json_encode( $cart, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT ) . ');' );
		}
	}
);

add_filter(
	'script_loader_tag',
	function ( $tag, $handle ) {
		if ( 'linnet-track' !== $handle ) {
			return $tag;
		}
		$s     = linnet_settings();
		$extra = ' data-key="' . esc_attr( $s['key'] ) . '"' . ( 'wait' === $s['consent'] ? ' data-consent="wait"' : '' );
		return preg_replace( '/(<script\b[^>]*?)(\ssrc=)/', '$1' . $extra . '$2', $tag, 1 );
	},
	10,
	2
);

add_filter(
	'plugin_action_links_' . plugin_basename( __FILE__ ),
	function ( $links ) {
		array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=linnet-marketing' ) ) . '">' . esc_html__( 'Settings', 'linnet-marketing' ) . '</a>' );
		return $links;
	}
);
