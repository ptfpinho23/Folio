package io.github.ptfpinho23.folio;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.widget.FrameLayout;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.Toast;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String LOCAL = "https://appassets.androidplatform.net/";
    private static final int IMPORT = 1, EXPORT = 2, AUDIO = 3;
    private WebView web;
    private String origin;
    private ValueCallback<Uri[]> chooser;
    private byte[] export;
    private PermissionRequest mic;

    private void connect(String server) {
        startActivity(new Intent(this, SharedActivity.class).putExtra("server", server));
    }

    private void connectionError(boolean tls) {
        if (isFinishing() || isDestroyed() || web.getVisibility() != android.view.View.VISIBLE) return;
        web.setVisibility(android.view.View.INVISIBLE);
        String detail = tls ? "Check that the server uses HTTPS on this port and has a valid certificate."
            : "Check the server address and your Wi-Fi or VPN connection.";
        new AlertDialog.Builder(this).setTitle("Couldn’t open Folio")
            .setMessage(origin + "\n\n" + detail)
            .setNegativeButton("Local notes", (d, i) -> finish())
            .setPositiveButton("Retry", (d, i) -> {
                web.setVisibility(android.view.View.VISIBLE);
                web.loadUrl(origin);
            })
            .setOnCancelListener(d -> finish()).show();
    }

    private boolean trusted(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) &&
            origin.equals("https://" + uri.getEncodedAuthority() + "/");
    }

    private void message(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WorkspaceStore store = new WorkspaceStore(this);
        boolean remote = this instanceof SharedActivity;
        origin = remote ? getIntent().getStringExtra("server") : LOCAL;
        if (origin == null || !trusted(Uri.parse(origin))) { finish(); return; }
        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return WindowInsets.CONSUMED;
            });
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().getInsetsController().setSystemBarsAppearance(
                (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES ? 0 : android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
                android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " FolioAndroid/2");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
                if (remote && req.isForMainFrame()) {
                    connectionError(error.getErrorCode() == ERROR_FAILED_SSL_HANDSHAKE);
                }
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse response) {
                if (remote && req.isForMainFrame()) connectionError(false);
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                if (remote || !LOCAL.equals(req.getUrl().toString())) return null;
                try {
                    return new WebResourceResponse("text/html", "UTF-8", getAssets().open("Folio.html"));
                } catch (IOException e) { return null; }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri url = req.getUrl();
                if (!req.isForMainFrame()) return true;
                if (trusted(url)) return false;
                if (!remote && "https".equals(url.getScheme()) && "folio-connect".equals(url.getFragment())
                        && url.getUserInfo() == null && url.getHost() != null) {
                    connect("https://" + url.getEncodedAuthority() + "/");
                } else if (req.hasGesture() && ("https".equals(url.getScheme()) || "http".equals(url.getScheme()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                    catch (android.content.ActivityNotFoundException e) { message("No browser available."); }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                     FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), IMPORT);
                return true;
            }
            @Override public boolean onJsPrompt(WebView view, String url, String msg,
                                                String payload, JsPromptResult result) {
                // Derive the origin from the native activity and require the calling
                // frame and the top-level page to agree. Never take it from JS.
                if (url == null || view.getUrl() == null || !trusted(Uri.parse(url))
                        || !trusted(Uri.parse(view.getUrl()))) {
                    result.cancel();
                    return true;
                }
                if (!remote && "folio-forget".equals(msg)) {
                    store.forget();
                    result.confirm("ok");
                    return true;
                }
                if (!remote && "folio-server".equals(msg)) {
                    result.confirm(store.server());
                    return true;
                }
                if (remote && "folio-restore".equals(msg)) {
                    result.confirm(store.restore(origin));
                    return true;
                }
                if (remote && "folio-save".equals(msg)) {
                    boolean saved = payload != null && payload.length() <= 256 && store.save(origin, payload);
                    if (!saved) message("Couldn’t keep you signed in. Sign in again next time.");
                    result.confirm(saved ? "ok" : "");
                    return true;
                }
                if (remote && "folio-lock".equals(msg)) {
                    store.lock(origin);
                    result.confirm("ok");
                    return true;
                }
                if (!"folio-export".equals(msg)) return false;
                try {
                    JSONObject doc = new JSONObject(payload);
                    boolean json = "application/json".equals(doc.getString("type"));
                    export = doc.getString("data").getBytes(StandardCharsets.UTF_8);
                    String name = doc.getString("name").replaceAll("[^a-zA-Z0-9._ -]", "_");
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(json ? "application/json" : "text/markdown")
                        .putExtra(Intent.EXTRA_TITLE, name), EXPORT);
                } catch (Exception e) { export = null; message("Could not start export."); }
                result.confirm("");
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                String[] resources = request.getResources();
                if (!remote || !trusted(request.getOrigin()) || mic != null || resources.length != 1
                        || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0])) {
                    request.deny();
                    return;
                }
                mic = request;
                new AlertDialog.Builder(MainActivity.this).setTitle("Allow microphone for dictation?")
                    .setMessage(origin)
                    .setNegativeButton("Cancel", (d, i) -> finishMic(false))
                    .setOnCancelListener(d -> finishMic(false))
                    .setPositiveButton("Allow", (d, i) -> {
                        if (mic != request) return;
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                            finishMic(true);
                        else requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, AUDIO);
                    }).show();
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (mic == request) mic = null;
            }
        });
        web.loadUrl(origin);
        // Keep the offline editor underneath. Back returns to it without
        // immediately reopening the server or duplicating a restored activity.
        if (!remote && state == null && !store.server().isEmpty()) connect(store.server());
    }

    private void finishMic(boolean allowed) {
        if (mic == null) return;
        if (allowed) mic.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        else mic.deny();
        mic = null;
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] grants) {
        super.onRequestPermissionsResult(code, names, grants);
        if (code == AUDIO) finishMic(grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED);
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == IMPORT && chooser != null) {
            chooser.onReceiveValue(uri == null ? null : new Uri[]{uri});
            chooser = null;
        } else if (code == EXPORT) {
            byte[] content = export;
            export = null;
            if (uri == null) return;
            if (content == null) { message("Export interrupted. Please try again."); return; }
            new Thread(() -> {
                try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                    out.write(content);
                } catch (Exception e) { runOnUiThread(() -> message("Could not save this file.")); }
            }).start();
        }
    }

    @Override protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }
    @Override protected void onDestroy() {
        finishMic(false);
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
