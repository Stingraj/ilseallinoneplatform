<?php
/**
 * Runs the plugin against stand-ins for the WordPress functions it uses: php integrations/wordpress/tests/check.php
 * This checks the plugin's own logic. It does not replace trying it on a real WordPress site.
 */
define( 'ABSPATH', __DIR__ );
$GLOBALS['hooks'] = array(); $GLOBALS['options'] = array(); $GLOBALS['inline'] = array(); $GLOBALS['scripts'] = array(); $GLOBALS['errors'] = array(); $GLOBALS['page'] = ''; $GLOBALS['editor'] = false;
function add_action( $h, $f ) { $GLOBALS['hooks'][ $h ][] = $f; }
function add_filter( $h, $f ) { $GLOBALS['hooks'][ $h ][] = $f; }
function get_option( $k, $d = false ) { return $GLOBALS['options'][ $k ] ?? $d; }
function esc_url_raw( $u, $p = null ) { return preg_match( '#^(' . implode( '|', $p ) . ')://#', $u ) ? $u : ''; }
function esc_url( $u ) { return htmlspecialchars( $u, ENT_QUOTES ); }
function esc_attr( $u ) { return htmlspecialchars( $u, ENT_QUOTES ); }
function esc_html__( $t ) { return htmlspecialchars( $t, ENT_QUOTES ); }
function __( $t ) { return $t; }
function untrailingslashit( $u ) { return rtrim( $u, '/' ); }
function wp_parse_url( $u, $c ) { return parse_url( $u, $c ); }
function add_settings_error( $a, $b, $m ) { $GLOBALS['errors'][] = $m; }
function shortcode_atts( $d, $a ) { return array_merge( $d, array_intersect_key( $a, $d ) ); }
function current_user_can() { return $GLOBALS['editor']; }
function add_shortcode( $n, $f ) { $GLOBALS['shortcodes'][ $n ] = $f; }
function wp_register_script() {}
function plugins_url( $f ) { return $f; }
function plugin_basename( $f ) { return basename( $f ); }
function register_block_type( $n, $a ) { $GLOBALS['blocks'][ $n ] = $a; }
function wp_enqueue_script( $h, $s ) { $GLOBALS['scripts'][ $h ] = $s; }
function wp_add_inline_script( $h, $c ) { $GLOBALS['inline'][] = $c; }
function wp_json_encode( $d, $f = 0 ) { return json_encode( $d, $f ); }
function wp_strip_all_tags( $t ) { return strip_tags( $t ); }
function wp_salt() { return 'salt'; }
function is_cart() { return 'cart' === $GLOBALS['page']; }
function is_checkout() { return in_array( $GLOBALS['page'], array( 'checkout', 'thanks' ), true ); }
function is_order_received_page() { return 'thanks' === $GLOBALS['page']; }
function get_woocommerce_currency() { return 'USD'; }
function wc_get_cart_url() { return 'https://shop.example/cart'; }
function wc_get_price_to_display( $p ) { return $p->price; }
class Product { public $price = '40'; public function get_name() { return 'Print </script><b>A&B</b>'; } }
class Basket {
	public $cart; public $session; public $lines = 1;
	public function __construct() { $this->cart = $this; $this->session = $this; }
	public function is_empty() { return 0 === $this->lines; }
	public function get_cart() { return array( array( 'data' => new Product(), 'product_id' => 7, 'quantity' => 2 ) ); }
	public function get_total() { return '80.00'; }
	public function get_customer_id() { return 'session-secret'; }
}
$GLOBALS['basket'] = new Basket();
function WC() { return $GLOBALS['basket']; }

$count = 0;
function check( $ok, $what ) { global $count; $count++; if ( ! $ok ) { fwrite( STDERR, "FAILED: $what\n" ); exit( 1 ); } }
function load_page( $page ) { $GLOBALS['page'] = $page; $GLOBALS['inline'] = array(); $GLOBALS['scripts'] = array(); foreach ( $GLOBALS['hooks']['wp_enqueue_scripts'] as $f ) { $f(); } return implode( "\n", $GLOBALS['inline'] ); }

require __DIR__ . '/../linnet-marketing/linnet-marketing.php';
foreach ( $GLOBALS['hooks']['init'] as $f ) { $f(); }
$form = $GLOBALS['shortcodes']['linnet_form'];

check( '' === $form( array( 'id' => 'news-letter' ) ), 'nothing is shown to visitors before the address is set' );
$GLOBALS['editor'] = true;
check( false !== strpos( $form( '' ), 'Settings, Marketing' ), 'an editor is told what is missing' );
$GLOBALS['editor'] = false;
load_page( 'home' );
check( array() === $GLOBALS['scripts'], 'no script is loaded before the plugin is set up' );

$clean = linnet_clean_settings( array( 'url' => ' https://studio.example/ ', 'key' => 'ab"c<1>', 'consent' => 'odd' ) );
check( array( 'url' => 'https://studio.example', 'key' => 'abc1', 'consent' => 'wait', 'carts' => 0 ) === $clean, 'settings are cleaned' );
$GLOBALS['options']['linnet_marketing'] = array_merge( $clean, array( 'carts' => 1 ) );
check( 'https://studio.example' === linnet_clean_settings( array( 'url' => 'http://evil.example' ) )['url'] && 1 === count( $GLOBALS['errors'] ), 'an address without https is refused' );
check( 'https://studio.example' === linnet_clean_settings( array( 'url' => 'javascript:alert(1)' ) )['url'] || '' === linnet_clean_settings( array( 'url' => 'javascript:alert(1)' ) )['url'], 'a script address is refused' );

check( '<script async src="https://studio.example/marketing/embed.js" data-form="news-letter"></script>' === $form( array( 'id' => 'news-letter' ) ), 'the form tag' );
check( '' === $form( array( 'id' => '"><script>' ) ), 'an id cannot carry markup' );
check( 'linnet_form_html' === $GLOBALS['blocks']['linnet/form']['render_callback'], 'the block shows the same form' );

check( false === strpos( load_page( 'home' ), 'mk.cart' ), 'baskets are reported on the basket and checkout pages only' );
$inline = load_page( 'cart' );
check( 'https://studio.example/marketing/track.js' === $GLOBALS['scripts']['linnet-track'], 'the visit script is loaded' );
check( false !== strpos( $inline, 'mk.cart(' ) && false === strpos( $inline, '</script' ), 'the basket is reported, and a product name cannot end the script' );
check( false === strpos( $inline, 'session-secret' ), 'the shop session never leaves the shop' );
preg_match( '/mk\.cart\((.*)\);/', $inline, $m );
$cart = json_decode( $m[1], true );
check( 80 == $cart['total'] && 'USD' === $cart['currency'] && 40 == $cart['items'][0]['price'] && 2 === $cart['items'][0]['quantity'] && 'Print A&B' === $cart['items'][0]['title'], 'the basket has the right shape' );
check( false === strpos( load_page( 'thanks' ), 'mk.cart' ), 'nothing is reported after the order' );
$GLOBALS['basket']->lines = 0;
check( false === strpos( load_page( 'cart' ), 'mk.cart' ), 'an empty basket is not reported' );

$tag = $GLOBALS['hooks']['script_loader_tag'][0]( "<script src='https://studio.example/marketing/track.js' id='linnet-track-js'></script>\n", 'linnet-track' );
check( false !== strpos( $tag, 'data-key="abc1" data-consent="wait" src=' ), 'the script carries the key and waits for consent' );
check( 'x' === $GLOBALS['hooks']['script_loader_tag'][0]( 'x', 'other' ), 'other scripts are left alone' );
echo "WordPress plugin: $count checks passed\n";
