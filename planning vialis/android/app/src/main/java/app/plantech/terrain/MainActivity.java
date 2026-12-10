package app.plantech.terrain;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.net.HttpURLConnection;
import java.net.URL;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;

/**
 * PlanTech mobile : une fenêtre plein écran sur la version mobile du planning (adresse /mobile du serveur).
 * - L'adresse du serveur est demandée au premier lancement (et modifiable ensuite depuis l'onglet « Plus »).
 * - Les liens hors serveur (Google Maps, Waze, téléphone, SMS…) s'ouvrent dans l'application Android correspondante.
 * - Sans réseau, la dernière version chargée de la page est réaffichée ; le planning vient de la copie
 *   enregistrée par l'appli (consultation seule jusqu'au retour du réseau).
 */
public class MainActivity extends Activity {

    private static final String PREFS = "plantech";
    private static final String KEY_SERVER = "server";
    private static final int BRAND = Color.parseColor("#4F46E5");
    private static final int DARK = Color.parseColor("#0A1022");

    private FrameLayout root;
    private WebView web;
    private View overlay;          // écran d'adresse du serveur ou écran d'erreur
    private String server = "";    // ex. http://192.168.1.20:8000/
    private ConnectivityManager cm;
    private ConnectivityManager.NetworkCallback netCb;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(DARK);
        setContentView(root);
        cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        server = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_SERVER, "");
        if (server.isEmpty()) {
            showSetup(false);
        } else {
            createWeb();
            if (state != null && web.restoreState(state) != null) return;
            loadApp();
        }
    }

    /* ------------------------------------------------------------------ fenêtre web */

    private void createWeb() {
        if (web != null) return;
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(DARK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);      // session et copie hors connexion du planning
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false); // les liens « nouvel onglet » passent par shouldOverrideUrlLoading
        s.setUserAgentString(s.getUserAgentString() + " PlanTechApp/" + versionName());
        applyCacheMode();
        web.addJavascriptInterface(new Bridge(), "PlanTechAndroid");
        web.setWebViewClient(new Client());
        web.setDownloadListener((url, ua, cd, mime, len) -> openExternal(Uri.parse(url)));
        root.addView(web, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        watchNetwork();
    }

    private void loadApp() {
        hideOverlay();
        applyCacheMode();
        web.loadUrl(server + "mobile");
    }

    /** En ligne : version à jour du serveur. Hors ligne : dernière version enregistrée de la page. */
    private void applyCacheMode() {
        if (web != null) web.getSettings().setCacheMode(isOnline() ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);
    }

    private boolean isOnline() {
        if (cm == null) return true;
        Network n = cm.getActiveNetwork();
        if (n == null) return false;
        NetworkCapabilities c = cm.getNetworkCapabilities(n);
        return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private void watchNetwork() {
        if (cm == null || netCb != null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        netCb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) { runOnUiThread(MainActivity.this::onNetworkBack); }
            @Override public void onLost(Network n) { runOnUiThread(MainActivity.this::applyCacheMode); }
        };
        try { cm.registerDefaultNetworkCallback(netCb); } catch (RuntimeException e) { netCb = null; }
    }

    private void onNetworkBack() {
        applyCacheMode();
        // la page n'avait pas pu s'afficher du tout : on réessaie automatiquement
        if (overlay != null && "error".equals(overlay.getTag())) loadApp();
    }

    private boolean isServerUrl(Uri u) {
        Uri s = Uri.parse(server);
        String scheme = u.getScheme();
        if (scheme == null || !(scheme.equals("http") || scheme.equals("https"))) return false;
        return u.getHost() != null && u.getHost().equalsIgnoreCase(s.getHost()) && port(u) == port(s);
    }

    private static int port(Uri u) {
        if (u.getPort() != -1) return u.getPort();
        return "https".equals(u.getScheme()) ? 443 : 80;
    }

    private void openExternal(Uri u) {
        try {
            Intent i;
            if ("intent".equals(u.getScheme())) {
                i = Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME);
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.setComponent(null);
                i.setSelector(null);
                try { startActivity(i); return; } catch (ActivityNotFoundException e) {
                    String fb = i.getStringExtra("browser_fallback_url");
                    if (fb == null) throw e;
                    i = new Intent(Intent.ACTION_VIEW, Uri.parse(fb));
                }
            } else {
                i = new Intent(Intent.ACTION_VIEW, u);
            }
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Aucune application de ce téléphone ne peut ouvrir ce lien", Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Toast.makeText(this, "Lien impossible à ouvrir", Toast.LENGTH_SHORT).show();
        }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return route(r.getUrl()); }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, String url) { return route(Uri.parse(url)); }

        private boolean route(Uri u) {
            if (isServerUrl(u)) return false; // page du planning : reste dans l'appli
            openExternal(u);                  // Maps, Waze, tel:, sms:… : application du téléphone
            return true;
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) showError(String.valueOf(e.getDescription()));
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (overlay != null && "error".equals(overlay.getTag()) && !"about:blank".equals(url)) {
                // la page a fini par se charger
                if (url.startsWith(server)) hideOverlay();
            }
        }
    }

    /** Petit pont appelé depuis la page (onglet « Plus »). */
    private class Bridge {
        @JavascriptInterface public String version() { return versionName(); }
        @JavascriptInterface public void changeServer() { runOnUiThread(() -> showSetup(true)); }
    }

    /* ------------------------------------------------------------------ écrans natifs */

    private void showSetup(boolean canCancel) {
        hideOverlay();
        ScrollView sv = new ScrollView(this);
        sv.setFillViewport(true);
        sv.setBackgroundColor(DARK);
        sv.setTag("setup");
        LinearLayout box = column();
        box.setGravity(Gravity.CENTER_VERTICAL);
        sv.addView(box, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout card = card();
        box.addView(card);
        card.addView(title("PlanTech"));
        card.addView(text("Adresse du serveur du planning", 15, Color.parseColor("#334155"), true));
        card.addView(text("Elle vous est donnée par le responsable du planning, par exemple 192.168.1.20:8000", 13, Color.parseColor("#64748B"), false));

        EditText in = new EditText(this);
        in.setSingleLine(true);
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        in.setImeOptions(EditorInfo.IME_ACTION_GO);
        in.setHint("192.168.1.20:8000");
        in.setText(server.isEmpty() ? "" : server.replaceAll("/$", ""));
        in.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        in.setTextColor(Color.parseColor("#0F172A"));
        in.setPadding(dp(14), dp(12), dp(14), dp(12));
        in.setBackground(rounded(Color.parseColor("#F1F5F9"), dp(12), Color.parseColor("#CBD5E1")));
        card.addView(in, lp(dp(14), dp(6)));

        TextView msg = text("", 14, Color.parseColor("#B91C1C"), false);
        msg.setVisibility(View.GONE);
        card.addView(msg, lp(dp(6), 0));

        ProgressBar pb = new ProgressBar(this);
        pb.setVisibility(View.GONE);
        card.addView(pb, lp(dp(8), 0));

        Button go = button("Se connecter", true);
        card.addView(go, lp(dp(14), 0));
        Button force = button("Utiliser cette adresse quand même", false);
        force.setVisibility(View.GONE);
        card.addView(force, lp(dp(8), 0));
        if (canCancel && !server.isEmpty()) {
            Button cancel = button("Annuler", false);
            cancel.setOnClickListener(v -> hideOverlay());
            card.addView(cancel, lp(dp(8), 0));
        }

        View.OnClickListener test = v -> {
            final String url = normalize(in.getText().toString());
            if (url == null) { msg.setText("Adresse incomplète."); msg.setVisibility(View.VISIBLE); return; }
            go.setEnabled(false); pb.setVisibility(View.VISIBLE); msg.setVisibility(View.GONE); force.setVisibility(View.GONE);
            new Thread(() -> {
                final String err = ping(url);
                runOnUiThread(() -> {
                    go.setEnabled(true); pb.setVisibility(View.GONE);
                    if (err == null) { useServer(url); return; }
                    msg.setText(err);
                    msg.setVisibility(View.VISIBLE);
                    force.setVisibility(View.VISIBLE);
                    force.setOnClickListener(x -> useServer(url));
                });
            }).start();
        };
        go.setOnClickListener(test);
        in.setOnEditorActionListener((v, id, ev) -> { test.onClick(go); return true; });

        overlay = sv;
        root.addView(sv, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        in.requestFocus();
    }

    private void useServer(String url) {
        boolean changed = !url.equals(server);
        server = url;
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_SERVER, url).apply();
        createWeb();
        if (changed) web.clearCache(false);
        loadApp();
    }

    private void showError(String detail) {
        if (overlay != null && "setup".equals(overlay.getTag())) return;
        hideOverlay();
        LinearLayout box = column();
        box.setGravity(Gravity.CENTER);
        box.setTag("error");
        box.setBackgroundColor(DARK);
        LinearLayout card = card();
        box.addView(card);
        card.addView(title("Planning injoignable"));
        card.addView(text("Le serveur " + Uri.parse(server).getAuthority() + " ne répond pas.", 15, Color.parseColor("#334155"), false));
        card.addView(text("Vérifiez la connexion internet (ou le VPN de l'entreprise si vous êtes hors des locaux).", 14, Color.parseColor("#64748B"), false), lp(dp(6), 0));
        if (detail != null && !detail.isEmpty()) card.addView(text(detail, 12, Color.parseColor("#94A3B8"), false), lp(dp(6), 0));
        Button retry = button("Réessayer", true);
        retry.setOnClickListener(v -> loadApp());
        card.addView(retry, lp(dp(16), 0));
        Button change = button("Changer l'adresse du serveur", false);
        change.setOnClickListener(v -> showSetup(true));
        card.addView(change, lp(dp(8), 0));
        overlay = box;
        root.addView(box, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void hideOverlay() {
        if (overlay != null) { root.removeView(overlay); overlay = null; }
    }

    /* ------------------------------------------------------------------ outils */

    /** « 192.168.1.20:8000 », « http://serveur/planning/mobile »… → « http://192.168.1.20:8000/ ». */
    static String normalize(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) return null;
        if (!s.matches("(?i)^https?://.*")) s = "http://" + s;
        Uri u = Uri.parse(s);
        if (u.getHost() == null || u.getHost().isEmpty()) return null;
        String path = u.getPath() == null ? "" : u.getPath();
        path = path.replaceAll("(?i)/(mobile(\\.html)?|m|index\\.html)/?$", "/");
        if (!path.endsWith("/")) path += "/";
        return u.getScheme().toLowerCase() + "://" + u.getEncodedAuthority() + path;
    }

    /** null si l'adresse répond comme un serveur PlanTech, sinon le message à afficher. */
    private static String ping(String base) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "api/ping").openConnection();
            c.setConnectTimeout(6000);
            c.setReadTimeout(6000);
            int code = c.getResponseCode();
            if (code != 200) return "Le serveur répond, mais ce n'est pas le planning (code " + code + ").";
            InputStream is = c.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[2048];
            int n;
            while ((n = is.read(buf)) > 0 && bo.size() < 8192) bo.write(buf, 0, n);
            if (!bo.toString("UTF-8").contains("\"mode\"")) return "Cette adresse ne correspond pas au serveur du planning.";
            return null;
        } catch (Exception e) {
            return "Impossible de joindre cette adresse. Vérifiez-la, ainsi que la connexion (Wi-Fi de l'entreprise ou VPN).";
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private String versionName() {
        try {
            PackageInfo p = getPackageManager().getPackageInfo(getPackageName(), 0);
            return p.versionName;
        } catch (Exception e) {
            return "1.0";
        }
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private LinearLayout column() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(dp(20), dp(24), dp(20), dp(24));
        return l;
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(22), dp(22), dp(22), dp(22));
        c.setBackground(rounded(Color.WHITE, dp(22), 0));
        return c;
    }

    private TextView title(String t) {
        TextView v = text(t, 24, Color.parseColor("#0F172A"), true);
        v.setPadding(0, 0, 0, dp(10));
        return v;
    }

    private TextView text(String t, int sp, int color, boolean bold) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        v.setTextColor(color);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }

    private Button button(String t, boolean primary) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(primary ? Color.WHITE : Color.parseColor("#334155"));
        b.setBackground(rounded(primary ? BRAND : Color.parseColor("#F1F5F9"), dp(14), 0));
        b.setMinHeight(dp(52));
        b.setStateListAnimator(null);
        return b;
    }

    private static GradientDrawable rounded(int fill, int radius, int stroke) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(radius);
        if (stroke != 0) g.setStroke(2, stroke);
        return g;
    }

    private static LinearLayout.LayoutParams lp(int top, int bottom) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = top;
        p.bottomMargin = bottom;
        return p;
    }

    /* ------------------------------------------------------------------ cycle de vie */

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (overlay != null && "setup".equals(overlay.getTag()) && !server.isEmpty() && web != null) { hideOverlay(); return; }
        if (web != null && overlay == null && web.canGoBack()) { web.goBack(); return; } // ferme d'abord les fenêtres de la page
        super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) { web.onResume(); applyCacheMode(); }
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (netCb != null && cm != null) { try { cm.unregisterNetworkCallback(netCb); } catch (RuntimeException ignored) { } }
        if (web != null) { root.removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }
}
