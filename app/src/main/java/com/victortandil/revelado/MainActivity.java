package com.victortandil.revelado;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Contenedor nativo: sirve el editor desde los assets y le da galería, guardado, compartir y actualización. */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net", BASE = "https://" + HOST + "/";
    static final String RELEASES = "https://github.com/victortandil/revelado/releases/download/";
    String waCb;
    static final int PICK_MANY = 4, PICK = 1, SAVE_AS = 2, SOURCES = 3, WA = 200, MAX_SIDE = 4096;
    static volatile MainActivity current;

    private WebView web;
    private FrameLayout root;
    private final Map<String, Uri> media = new ConcurrentHashMap<>();
    private final ExecutorService io = Executors.newSingleThreadExecutor(), aiThread = Executors.newSingleThreadExecutor();
    private final Map<String, byte[]> blobs = new ConcurrentHashMap<>();
    private final Map<Integer, AiJob> aiJobs = new ConcurrentHashMap<>();
    private int aiSeq; private Ai ai;
    private volatile String pickId, pendingUrl, updateUrl;
    private volatile Job job, asJob;
    private boolean ready;

    private static class AiJob { org.json.JSONObject spec; java.io.ByteArrayOutputStream data = new java.io.ByteArrayOutputStream(1 << 20); }
    private static class Job { String id, name, mime, mode; File file; OutputStream out; }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        current = this;
        ai = new Ai(getApplicationContext());
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler(); final File crash = new File(getFilesDir(), "cierre.txt");
        if (!(prev instanceof Crash)) Thread.setDefaultUncaughtExceptionHandler(new Crash(prev, crash));
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(0x17, 0x17, 0x17));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        root.setOnApplyWindowInsetsListener((v, in) -> { insets(in); return in; });
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
        clearTemp();
        take(getIntent());
        createWeb();
    }

    private static final class Crash implements Thread.UncaughtExceptionHandler {
        private final Thread.UncaughtExceptionHandler prev; private final File f;
        Crash(Thread.UncaughtExceptionHandler p, File f) { prev = p; this.f = f; }
        @Override public void uncaughtException(Thread t, Throwable e) { try (FileOutputStream o = new FileOutputStream(f)) { o.write((System.currentTimeMillis() + "\n" + e + "\n" + Log.getStackTraceString(e)).getBytes("UTF-8")); } catch (Throwable ignored) { } if (prev != null) prev.uncaughtException(t, e); }
    }

    private void createWeb() {
        ready = false;
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(0x17, 0x17, 0x17));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setTextZoom(100); s.setSupportZoom(false);
        web.addJavascriptInterface(new Bridge(), "Nativo");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage m) { Log.i("Revelado", m.messageLevel() + " " + m.message() + " @" + m.sourceId() + ":" + m.lineNumber()); return true; }
            /* micrófono para "Grabar voz": solo lo pide la página propia de la app, y Android le pregunta a la persona la primera vez */
            @Override public void onPermissionRequest(final android.webkit.PermissionRequest r) { runOnUiThread(() -> {
                boolean mic = false; for (String x : r.getResources()) if (android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(x)) mic = true;
                if (!mic || r.getOrigin() == null || !BASE.startsWith(r.getOrigin().toString().replaceAll("/$", ""))) { r.deny(); return; }
                if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED) { r.grant(new String[] { android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE }); return; }
                micReq = r; requestPermissions(new String[] { android.Manifest.permission.RECORD_AUDIO }, 77); }); }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(BASE + "index.html");
    }

    private void insets(WindowInsets in) {
        int top, bot, ime = 0, l, r;
        if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets a = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            top = a.top; bot = a.bottom; l = a.left; r = a.right; ime = in.getInsets(WindowInsets.Type.ime()).bottom;
        } else { top = in.getSystemWindowInsetTop(); bot = in.getSystemWindowInsetBottom(); l = in.getSystemWindowInsetLeft(); r = in.getSystemWindowInsetRight(); if (bot > 200 * getResources().getDisplayMetrics().density) { ime = bot; bot = 0; } }
        root.setPadding(l, 0, r, ime);
        if (!ready) return;
        float d = getResources().getDisplayMetrics().density;
        web.evaluateJavascript("document.documentElement.style.setProperty('--st','" + (top / d) + "px');document.documentElement.style.setProperty('--sb','" + (ime > 0 ? 0 : bot / d) + "px');dispatchEvent(new Event('resize'))", null);
    }

    private void take(Intent i) {
        if (i == null || i.getAction() == null) return;
        Uri u = null;
        if (Intent.ACTION_SEND.equals(i.getAction())) u = i.getParcelableExtra(Intent.EXTRA_STREAM);
        else if (Intent.ACTION_VIEW.equals(i.getAction()) || Intent.ACTION_EDIT.equals(i.getAction())) u = i.getData();
        if (u != null && "content".equals(u.getScheme())) pendingUrl = tag(u);
        if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) { // varias fotos compartidas desde la galería: van al collage
            java.util.ArrayList<Uri> L = new java.util.ArrayList<>();
            try { java.util.ArrayList<Uri> x = android.os.Build.VERSION.SDK_INT >= 33 ? i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class) : i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (x != null) L.addAll(x); } catch (Exception e) { Log.e("Revelado", "compartidas", e); }
            if (L.isEmpty() && i.getClipData() != null) { ClipData c = i.getClipData(); for (int k = 0; k < c.getItemCount(); k++) if (c.getItemAt(k).getUri() != null) L.add(c.getItemAt(k).getUri()); }
            StringBuilder b = new StringBuilder(); for (Uri q : L) if (q != null && "content".equals(q.getScheme())) b.append(b.length() > 0 ? "\n" : "").append(tag(q));
            if (b.length() > 0) pendingUrl = b.toString();
        }
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); take(i); if (ready && pendingUrl != null) { String p = pendingUrl; pendingUrl = null; js("in", p, null); } }

    private String tag(Uri u) { String t = null; try { t = getContentResolver().getType(u); } catch (Exception ignored) { } String ps = String.valueOf(u.getPath()).toLowerCase(); boolean v = t != null ? t.startsWith("video/") : ps.contains("/video/") || ps.matches(".*\\.(mp4|m4v|mov|3gp|webm)$"); return expose(u) + (v ? "#video" : ""); } // los videos van al editor de video
    private String expose(Uri u) { String k = UUID.randomUUID().toString(); media.put(k, u); return BASE + "media/" + k; }

    volatile boolean packStop;
    File packFile(String p) { if (p == null || p.isEmpty() || p.contains("..") || p.startsWith("/") || !p.matches("(ai|m)/[A-Za-z0-9_./ áéíóúñÁÉÍÓÚÑ()'&,+-]+")) return null; return new File(new File(getFilesDir(), "packs"), p); }
    void js(String kind, String a, String b) {
        String c = "window.__nat&&__nat(" + JSONObject.quote(kind) + "," + JSONObject.quote(a) + "," + (b == null ? "null" : JSONObject.quote(b)) + ")";
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(c, null); });
    }

    private void back() { if (!ready) { moveTaskToBack(true); return; } web.evaluateJavascript("window.__back?__back():false", r -> { if (!"true".equals(r)) moveTaskToBack(true); }); }
    @Override public void onBackPressed() { back(); }
    @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
    @Override protected void onDestroy() { if (current == this) current = null; if (web != null) { root.removeAllViews(); web.destroy(); web = null; } io.shutdown(); aiThread.execute(ai::free); aiThread.shutdown(); super.onDestroy(); }

    // ---------- archivos del editor ----------
    private class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }
        @Override public void onPageFinished(WebView v, String url) { ready = true; root.requestApplyInsets(); }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { // Android mató el motor: se recarga y el borrador queda para seguir
            try (FileOutputStream o = new FileOutputStream(new File(getFilesDir(), "cierre.txt"))) { o.write((System.currentTimeMillis() + "\nAndroid cerró el motor del editor" + (d.didCrash() ? " por una falla" : " por falta de memoria") + "\n").getBytes("UTF-8")); } catch (IOException ignored) { }
            root.removeAllViews(); v.destroy(); createWeb(); return true;
        }
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String p = u.getPath() == null ? "" : u.getPath().substring(1);
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-store");
            try {
                if (p.startsWith("aiout/")) { byte[] b = blobs.remove(p.substring(6)); if (b == null) throw new IOException("sin datos"); return new WebResourceResponse("application/octet-stream", null, 200, "OK", h, new ByteArrayInputStream(b)); }
                if (p.startsWith("tts/")) { File f = ttsFiles.get(p.substring(4)); if (f == null || !f.exists()) throw new IOException("sin voz"); return new WebResourceResponse("audio/wav", null, 200, "OK", h, new java.io.FileInputStream(f)); }
                if (p.matches("song/\\d+")) return ranged(songUri(p.substring(5)), true, r, h); /* canción del teléfono: se lee directo, sin copiarla */
                if (p.startsWith("media/") || p.startsWith("keep/")) { Uri m = p.startsWith("keep/") ? keepUri(p.substring(5)) : media.get(p.substring(6)); if (m == null) throw new IOException("sin permiso"); if ("size".equals(u.getQuery())) { long n = vidFile(m).length(); return new WebResourceResponse("text/plain", "utf-8", 200, "OK", h, new ByteArrayInputStream(String.valueOf(n).getBytes())); }
                    if (u.getQuery() != null && u.getQuery().startsWith("r=")) { /* pedazo pedido por la app, sin encabezado Range: el WebView no lo toca */
                        String[] q = u.getQuery().substring(2).split("-"); File vf = vidFile(m); long a0 = Long.parseLong(q[0]), b0 = Math.min(vf.length() - 1, Long.parseLong(q[1])); int n = (int) Math.max(0, b0 - a0 + 1); byte[] buf = new byte[n];
                        try (java.io.RandomAccessFile raf = new java.io.RandomAccessFile(vf, "r")) { raf.seek(a0); raf.readFully(buf); }
                        return new WebResourceResponse("application/octet-stream", null, 200, "OK", h, new ByteArrayInputStream(buf)); }
                    if ("vid".equals(u.getQuery()) || r.getRequestHeaders().containsKey("Range") || r.getRequestHeaders().containsKey("range")) return ranged(m, r, h);
                    if ("raw".equals(u.getQuery())) return new WebResourceResponse("application/octet-stream", null, 200, "OK", h, getContentResolver().openInputStream(m)); return new WebResourceResponse("application/octet-stream", null, 200, "OK", h, photo(m)); }
                if (p.matches("(e|s|fonts)/.*")) h.put("Cache-Control", "max-age=604800");
                if (p.contains("..")) throw new IOException(p);
                { File pf = packFile(p); if (pf != null && pf.isFile()) { h.put("Content-Length", String.valueOf(pf.length())); return new WebResourceResponse(mime(p), p.matches(".*\\.(html|js|mjs|css)") ? "utf-8" : null, 200, "OK", h, new java.io.FileInputStream(pf)); } } /* recursos bajados una sola vez */
                return new WebResourceResponse(mime(p), p.matches(".*\\.(html|js|mjs|css)") ? "utf-8" : null, 200, "OK", h, getAssets().open("www/" + p));
            } catch (Exception e) {
                Log.w("Revelado", "404 " + p, e);
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new ByteArrayInputStream(new byte[0]));
            }
        }
    }

    private static String mime(String p) {
        switch (p.substring(p.lastIndexOf('.') + 1)) {
            case "html": return "text/html"; case "js": case "mjs": return "text/javascript"; case "css": return "text/css"; case "wasm": return "application/wasm";
            case "woff2": return "font/woff2"; case "jpg": return "image/jpeg"; case "png": return "image/png"; case "webp": return "image/webp"; case "json": return "application/json"; case "m4a": return "audio/mp4"; case "mp4": return "video/mp4"; default: return "application/octet-stream";
        }
    }

    /** Formatos comunes pasan tal cual; HEIC, RAW y fotos enormes se convierten acá para no agotar la memoria. */
    private InputStream photo(Uri u) throws IOException {
        String t = getContentResolver().getType(u);
        final int[] sz = new int[2]; final boolean[] big = {false};
        ImageDecoder.Source src = ImageDecoder.createSource(getContentResolver(), u);
        boolean web = t != null && t.matches("image/(jpeg|jpg|png|webp|gif|bmp|avif)");
        if (web) {
            android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options(); o.inJustDecodeBounds = true;
            try (InputStream i = getContentResolver().openInputStream(u)) { android.graphics.BitmapFactory.decodeStream(i, null, o); }
            if (o.outWidth <= MAX_SIDE * 1.3 && o.outHeight <= MAX_SIDE * 1.3) return getContentResolver().openInputStream(u);
        }
        Bitmap bm = ImageDecoder.decodeBitmap(src, (d, info, s) -> {
            d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            int w = info.getSize().getWidth(), h = info.getSize().getHeight(); float k = Math.min(1f, (float) MAX_SIDE / Math.max(w, h));
            if (k < 1) d.setTargetSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
        });
        File f = File.createTempFile("abrir", ".img", getCacheDir());
        try (OutputStream o = new FileOutputStream(f)) { bm.compress(bm.hasAlpha() ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, 97, o); }
        bm.recycle();
        InputStream in = new FileInputStream(f); f.delete(); return in;
    }

    private void clearTemp() { File[] l = getCacheDir().listFiles((d, n) -> n.startsWith("abrir") || n.startsWith("salida") || n.endsWith(".apk")); if (l != null) for (File f : l) f.delete(); }

    // ---------- puente ----------
    private class Bridge {
        @JavascriptInterface public String version() { return BuildConfig.VERSION_NAME; }
        @JavascriptInterface public String pending() { String p = pendingUrl; pendingUrl = null; return p; }
        @JavascriptInterface public int aiBegin(String spec) { try { AiJob j = new AiJob(); j.spec = new org.json.JSONObject(spec); int id; synchronized (aiJobs) { id = ++aiSeq; } aiJobs.put(id, j); return id; } catch (Exception e) { Log.e("Revelado", "ia", e); return -1; } }
        @JavascriptInterface public boolean aiChunk(int id, String b64) { AiJob j = aiJobs.get(id); if (j == null) return false; try { byte[] b = Base64.decode(b64, Base64.DEFAULT); j.data.write(b, 0, b.length); return true; } catch (OutOfMemoryError e) { aiJobs.remove(id); return false; } }
        @JavascriptInterface public void aiRun(String cb, int id) {
            final AiJob j = aiJobs.remove(id); if (j == null) { js("r", cb, "error:trabajo perdido"); return; }
            aiThread.execute(() -> { try { String k = UUID.randomUUID().toString(); byte[] out = ai.run(j.spec, j.data.toByteArray()); blobs.put(k, out); js("r", cb, BASE + "aiout/" + k); } catch (Throwable e) { Log.e("Revelado", "ia", e); js("r", cb, "error:" + (e instanceof OutOfMemoryError ? "falta memoria en el teléfono" : String.valueOf(e.getMessage()))); } });
        }
        // ---------- red: solo Cloudflare (con la cuenta del usuario) y AI Horde ----------
        @JavascriptInterface public int netBegin() { AiJob j = new AiJob(); int id; synchronized (aiJobs) { id = ++aiSeq; } aiJobs.put(id, j); return id; }
        @JavascriptInterface public boolean netHasKey() { android.content.SharedPreferences p = getSharedPreferences("nube", MODE_PRIVATE); return !p.getString("cuenta", "").isEmpty() && !p.getString("token", "").isEmpty(); }
        @JavascriptInterface public void netSetKey(String cuenta, String token) { getSharedPreferences("nube", MODE_PRIVATE).edit().putString("cuenta", cuenta == null ? "" : cuenta.trim()).putString("token", token == null ? "" : token.trim()).apply(); }
        @JavascriptInterface public void netRun(String cb, int id, String method, String url, String headers) {
            final AiJob j = aiJobs.remove(id);
            io.execute(() -> {
                try {
                    android.content.SharedPreferences pr = getSharedPreferences("nube", MODE_PRIVATE);
                    String u = url; boolean cf = u.startsWith("https://api.cloudflare.com/client/v4/accounts/{CUENTA}/ai/run/");
                    if (cf) { String a = pr.getString("cuenta", ""); if (!a.matches("[0-9a-fA-F]{16,64}")) throw new IOException("Falta el ID de cuenta de Cloudflare en Opciones"); u = u.replace("{CUENTA}", a); }
                    else if (!(u.startsWith("https://aihorde.net/api/v2/") || (method.equals("GET") && new URL(u).getHost().endsWith(".r2.cloudflarestorage.com")))) throw new IOException("Dirección no permitida");
                    HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection(); c.setConnectTimeout(20000); c.setReadTimeout(180000); c.setRequestMethod(method);
                    org.json.JSONObject hd = new org.json.JSONObject(headers == null || headers.isEmpty() ? "{}" : headers); for (java.util.Iterator<String> it = hd.keys(); it.hasNext(); ) { String k = it.next(); if (!k.equalsIgnoreCase("authorization")) c.setRequestProperty(k, hd.getString(k)); }
                    if (cf) { String t = pr.getString("token", ""); if (t.isEmpty()) throw new IOException("Falta el token de Cloudflare en Opciones"); c.setRequestProperty("Authorization", "Bearer " + t); }
                    if (j != null && j.data.size() > 0) { c.setDoOutput(true); c.setFixedLengthStreamingMode(j.data.size()); try (OutputStream o = c.getOutputStream()) { j.data.writeTo(o); } }
                    int code = c.getResponseCode(); InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream(); java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); if (in != null) try (InputStream q = in) { pipe(q, b, null); }
                    String k = UUID.randomUUID().toString(); blobs.put(k, b.toByteArray()); js("r", cb, code + " " + BASE + "aiout/" + k);
                } catch (Exception e) { Log.e("Revelado", "red", e); js("r", cb, "error:" + (e instanceof java.net.UnknownHostException ? "Sin conexión a internet" : e instanceof java.net.SocketTimeoutException ? "El servidor tardó demasiado" : String.valueOf(e.getMessage()))); }
            });
        }
        /** Respaldo si la API de GitHub no responde (límite de pedidos): la página de la última versión redirige a su etiqueta. */
        @JavascriptInterface public String latestTag() { try { HttpURLConnection c = (HttpURLConnection) new URL("https://github.com/victortandil/Revelado/releases/latest").openConnection(); c.setInstanceFollowRedirects(false); c.setConnectTimeout(10000); c.setReadTimeout(10000); c.setRequestMethod("HEAD"); c.getResponseCode(); String l = c.getHeaderField("Location"); c.disconnect(); if (l == null) return ""; int i = l.indexOf("/tag/"); return i < 0 ? "" : l.substring(i + 5); } catch (Exception e) { Log.w("Revelado", "etiqueta", e); return ""; } }
        // ---------- stickers de WhatsApp ----------
        @JavascriptInterface public String waAdd(String b64, String emoji) { try { return StickerProvider.add(MainActivity.this, android.util.Base64.decode(b64, android.util.Base64.DEFAULT), emoji).toString(); } catch (Exception e) { Log.e("Revelado", "sticker", e); return "error:" + e.getMessage(); } }
        @JavascriptInterface public String waPacks() { try { org.json.JSONArray P = StickerProvider.packs(MainActivity.this), o = new org.json.JSONArray(); for (int i = 0; i < P.length(); i++) { org.json.JSONObject p = P.getJSONObject(i), q = new org.json.JSONObject().put("id", p.getString("id")).put("name", p.getString("name")); org.json.JSONArray f = p.getJSONArray("files"), th = new org.json.JSONArray(); java.io.File d = StickerProvider.dir(MainActivity.this, p.getString("id")); for (int k = 0; k < f.length(); k++) th.put(new org.json.JSONObject().put("file", f.getString(k)).put("src", "data:image/webp;base64," + android.util.Base64.encodeToString(java.nio.file.Files.readAllBytes(new java.io.File(d, f.getString(k)).toPath()), android.util.Base64.NO_WRAP))); o.put(q.put("stickers", th)); } return o.toString(); } catch (Exception e) { return "[]"; } }
        @JavascriptInterface public void waRemove(String id, String file) { try { StickerProvider.remove(MainActivity.this, id, file); } catch (Exception e) { Log.e("Revelado", "sticker", e); } }
        // Voz en off: la voz del teléfono escribe un WAV que la página lee como sonido
        @JavascriptInterface public void ttsVoices(String id) { runOnUiThread(() -> ttsInit(() -> { org.json.JSONArray a = new org.json.JSONArray(); try { if (ttsOk && tts.getVoices() != null) { int k = 0; for (Voice v : tts.getVoices()) { if (v.getFeatures() != null && v.getFeatures().contains("notInstalled")) continue; org.json.JSONObject o = new org.json.JSONObject(); o.put("n", v.getName()); o.put("l", v.getLocale().toLanguageTag()); o.put("d", v.getLocale().getDisplayName(new java.util.Locale("es")) + " " + (++k) + (v.isNetworkConnectionRequired() ? " (internet)" : "")); a.put(o); } } } catch (Exception e) { Log.e("Revelado", "voces", e); } js("r", id, a.toString()); })); }
        @JavascriptInterface public void ttsSay(String id, String text, String voice, double rate, double pitch) { runOnUiThread(() -> ttsInit(() -> { if (!ttsOk) { js("r", id, null); return; } try { boolean set = false; if (voice != null && !voice.isEmpty() && tts.getVoices() != null) for (Voice v : tts.getVoices()) if (v.getName().equals(voice)) { tts.setVoice(v); set = true; break; } if (!set) tts.setLanguage(new java.util.Locale("es", "AR")); tts.setSpeechRate((float) rate); tts.setPitch((float) pitch); String u = "v" + System.nanoTime(); File f = new File(getCacheDir(), u + ".wav"); ttsFiles.put(u, f); ttsCb.put(u, id); if (tts.synthesizeToFile(text, null, f, u) != TextToSpeech.SUCCESS) { ttsCb.remove(u); js("r", id, null); } } catch (Exception e) { Log.e("Revelado", "voz", e); js("r", id, null); } })); }
        @JavascriptInterface public void shareApp(String what) { runOnUiThread(() -> { try { Intent s;
            if ("apk".equals(what)) { Uri u = Uri.parse("content://" + getPackageName() + ".apk/Revelado-" + BuildConfig.VERSION_NAME + ".apk"); s = new Intent(Intent.ACTION_SEND).setType("application/vnd.android.package-archive").putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); s.setClipData(ClipData.newRawUri("Revelado", u)); }
            else s = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Revelado, editor de fotos (Android 10 o más nuevo). Bajalo e instalalo desde acá: https://github.com/victortandil/Revelado/releases/latest/download/Revelado.apk");
            startActivity(Intent.createChooser(s, "Compartir Revelado")); } catch (Exception e) { Log.e("Revelado", "compartir app", e); } }); }
        @JavascriptInterface public String waApp() { for (String p : new String[] { "com.whatsapp", "com.whatsapp.w4b" }) try { getPackageManager().getPackageInfo(p, 0); return p; } catch (Exception ignored) { } return ""; }
        @JavascriptInterface public void waEnable(String cb, String id, String name) { runOnUiThread(() -> { String app = waApp(); if (app.isEmpty()) { js("r", cb, "error:WhatsApp no está instalado"); return; } waCb = cb; Intent i = new Intent("com.whatsapp.intent.action.ENABLE_STICKER_PACK").putExtra("sticker_pack_id", id).putExtra("sticker_pack_authority", StickerProvider.authority(MainActivity.this)).putExtra("sticker_pack_name", name).setPackage(app); try { startActivityForResult(i, WA); } catch (ActivityNotFoundException e) { waCb = null; js("r", cb, "error:Esta versión de WhatsApp no acepta stickers de otras apps"); } }); }
        @JavascriptInterface public void aiFree() { aiThread.execute(ai::free); }
        @JavascriptInterface public boolean hasModel(String n) { return n.equals("lama") && Ai.modelFile(MainActivity.this, n).exists(); }
        @JavascriptInterface public void dropModel(String n) { if (n.equals("lama")) aiThread.execute(() -> { ai.free(); Ai.modelFile(MainActivity.this, n).delete(); }); }
        // ---------- recursos que se bajan una sola vez y quedan fuera del instalador ----------
        @JavascriptInterface public String packSizes(String paths) { org.json.JSONArray o = new org.json.JSONArray(); try { org.json.JSONArray in = new org.json.JSONArray(paths); for (int i = 0; i < in.length(); i++) { File f = packFile(in.getString(i)); o.put(f != null && f.isFile() ? f.length() : -1); } } catch (Exception e) { Log.e("Revelado", "packSizes", e); } return o.toString(); }
        @JavascriptInterface public void packDrop(String paths) { try { org.json.JSONArray in = new org.json.JSONArray(paths); for (int i = 0; i < in.length(); i++) { File f = packFile(in.getString(i)); if (f != null) { f.delete(); new File(f.getPath() + ".part").delete(); } } } catch (Exception e) { Log.e("Revelado", "packDrop", e); } }
        @JavascriptInterface public void packStop() { packStop = true; }
        @JavascriptInterface public double packFree() { return getFilesDir().getUsableSpace(); }
        @JavascriptInterface public void packGet(String path, String url, double size) {
            final File f = packFile(path); if (f == null || url == null || !url.toLowerCase().startsWith(RELEASES)) { js("pk", "error", "Dirección no válida"); return; }
            packStop = false;
            io.execute(() -> {
                File tmp = new File(f.getPath() + ".part"); final long total = (long) size;
                try {
                    f.getParentFile().mkdirs(); long have = tmp.isFile() ? tmp.length() : 0; if (have >= total) { tmp.delete(); have = 0; }
                    if (getFilesDir().getUsableSpace() < (total - have) + (64L << 20)) throw new IOException("No hay espacio libre suficiente");
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(); c.setConnectTimeout(15000); c.setReadTimeout(30000); if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
                    int code = c.getResponseCode(); if (code == 200) have = 0; else if (code != 206) throw new IOException("El servidor respondió " + code);
                    long done = have, lastT = 0; byte[] b = new byte[1 << 16]; int n;
                    try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(tmp, have > 0)) { while ((n = in.read(b)) > 0) { if (packStop) throw new IOException("cancelado"); o.write(b, 0, n); done += n; long now = System.currentTimeMillis(); if (now - lastT > 250) { lastT = now; js("pk", "pct", String.valueOf(done)); } } }
                    if (tmp.length() != total) { if (tmp.length() > total) tmp.delete(); throw new IOException("La descarga quedó incompleta"); }
                    f.delete(); if (!tmp.renameTo(f)) throw new IOException("No se pudo guardar"); js("pk", "ok", path);
                } catch (Exception e) { Log.e("Revelado", "recurso " + path, e); js("pk", "error", e instanceof java.net.UnknownHostException ? "Sin conexión a internet" : String.valueOf(e.getMessage())); } /* lo bajado queda en .part y se retoma la próxima vez */
            });
        }
        @JavascriptInterface public void getModel(String n, String url, double size) {
            if (!n.equals("lama") || !url.toLowerCase().startsWith(RELEASES)) { js("dl", "error", "Dirección no válida"); return; }
            io.execute(() -> {
                File tmp = new File(getFilesDir(), n + ".part"); final long total = (long) size;
                try {
                    if (getFilesDir().getUsableSpace() < total * 1.2) throw new IOException("No hay espacio libre suficiente");
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(); c.setConnectTimeout(15000); c.setReadTimeout(30000); int code = c.getResponseCode(); if (code != 200) throw new IOException("El servidor respondió " + code);
                    final int[] last = {-1}; try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(tmp)) { pipe(in, o, x -> { int q = (int) (x * 100 / total); if (q != last[0]) { last[0] = q; js("dl", "pct", String.valueOf(Math.min(100, q))); } }); }
                    if (tmp.length() != total) throw new IOException("La descarga quedó incompleta"); if (!tmp.renameTo(Ai.modelFile(MainActivity.this, n))) throw new IOException("No se pudo guardar"); js("dl", "ok", null);
                } catch (Exception e) { Log.e("Revelado", "modelo", e); tmp.delete(); js("dl", "error", e instanceof java.net.UnknownHostException ? "Sin conexión a internet" : String.valueOf(e.getMessage())); }
            });
        }
        @JavascriptInterface public String device() { android.app.ActivityManager.MemoryInfo m = new android.app.ActivityManager.MemoryInfo(); ((android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE)).getMemoryInfo(m); android.content.pm.PackageInfo w = WebView.getCurrentWebViewPackage(); return Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + "), RAM " + (m.totalMem >> 20) + " MB (libre " + (m.availMem >> 20) + "), " + Runtime.getRuntime().availableProcessors() + " núcleos, WebView " + (w == null ? "?" : w.versionName); }
        @JavascriptInterface public String crashes() {
            org.json.JSONArray a = new org.json.JSONArray();
            try {
                if (Build.VERSION.SDK_INT >= 30) for (android.app.ApplicationExitInfo x : ((android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE)).getHistoricalProcessExitReasons(getPackageName(), 0, 8)) {
                    String m; switch (x.getReason()) { case android.app.ApplicationExitInfo.REASON_CRASH_NATIVE: m = "La app se cerró por una falla interna"; break; case android.app.ApplicationExitInfo.REASON_ANR: m = "La app dejó de responder"; break; case android.app.ApplicationExitInfo.REASON_LOW_MEMORY: m = x.getImportance() <= 125 ? "Android cerró la app por falta de memoria" : null; break; default: m = null; }
                    if (m != null) a.put(new org.json.JSONObject().put("d", x.getTimestamp()).put("m", m).put("x", String.valueOf(x.getDescription()) + " (memoria " + x.getPss() / 1024 + " MB)"));
                }
                File f = new File(getFilesDir(), "cierre.txt"); if (f.exists()) { String t; try (FileInputStream in = new FileInputStream(f)) { byte[] b = new byte[(int) f.length()]; int n = in.read(b); t = new String(b, 0, Math.max(0, n), "UTF-8"); } f.delete(); String[] q = t.split("\n", 3); a.put(new org.json.JSONObject().put("d", Long.parseLong(q[0])).put("m", q.length > 1 ? q[1] : "Cierre").put("x", q.length > 2 ? q[2] : "")); }
            } catch (Exception e) { Log.w("Revelado", "cierres", e); }
            java.util.List<org.json.JSONObject> l = new java.util.ArrayList<>(); for (int i = 0; i < a.length(); i++) l.add(a.optJSONObject(i)); l.sort((u, v) -> Long.compare(u.optLong("d"), v.optLong("d"))); return new org.json.JSONArray(l).toString();
        }
        @JavascriptInterface public void exit() { runOnUiThread(() -> moveTaskToBack(true)); }
        /* salir de verdad: se cierra la app y Android recupera toda la memoria */
        @JavascriptInterface public void keepVideo(String id, String url) {
            new Thread(() -> { try { int i = url.indexOf("media/"), j = url.indexOf("keep/"); if (j >= 0) { js("r", id, url.replaceAll("[?#].*$", "")); return; } Uri m = i < 0 ? null : media.get(url.substring(i + 6).replaceAll("[?#].*$", "")); if (m == null) { js("r", id, null); return; }
                File src = vidFile(m), dir = new File(getFilesDir(), "proj"); dir.mkdirs(); String n = Long.toHexString(m.toString().hashCode() & 0xffffffffL) + Long.toHexString(src.length() & 0xffffffL) + ".mp4"; File f = new File(dir, n);
                if (!f.exists() || f.length() != src.length()) { File tmp = new File(dir, n + ".part"); try (InputStream in = new java.io.FileInputStream(src); java.io.OutputStream out = new java.io.FileOutputStream(tmp)) { byte[] b = new byte[1 << 20]; int k; while ((k = in.read(b)) > 0) out.write(b, 0, k); } if (!tmp.renameTo(f)) throw new IOException("no se pudo copiar"); }
                js("r", id, BASE + "keep/" + n); } catch (Exception e) { Log.e("Revelado", "guardar video del proyecto", e); js("r", id, null); } }).start();
        }
        @JavascriptInterface public void dropKept(String names) { File dir = new File(getFilesDir(), "proj"); for (String n : names.split(",")) if (n.matches("[0-9a-f]{1,16}\\.mp4")) new File(dir, n).delete(); }
        @JavascriptInterface public void exitApp() { runOnUiThread(() -> { finishAndRemoveTask(); new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> android.os.Process.killProcess(android.os.Process.myPid()), 300); }); }
        @JavascriptInterface public void bars(boolean dark, String color) {
            runOnUiThread(() -> {
                try { root.setBackgroundColor(Color.parseColor(color)); } catch (Exception e) { root.setBackgroundColor(Color.rgb(0x17, 0x17, 0x17)); }
                if (Build.VERSION.SDK_INT >= 30) { WindowInsetsController c = getWindow().getInsetsController(); int m = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS; if (c != null) c.setSystemBarsAppearance(dark ? 0 : m, m); }
            });
        }
        @JavascriptInterface public void songs() { runOnUiThread(() -> { if (audioOk()) listSongs(); else requestPermissions(new String[] { audioPerm() }, 78); }); }
        @JavascriptInterface public void songsStop() { songRun++; }
        @JavascriptInterface public void appSettings() { runOnUiThread(() -> { try { startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception e) { Log.e("Revelado", "ajustes", e); } }); }
        @JavascriptInterface public void pick(String id) { pickType(id, "image/*"); }
        @JavascriptInterface public void pickMedia(String id) { /* fotos y videos juntos, para las plantillas */
            pickId = id; runOnUiThread(() -> { Intent i = new Intent(Intent.ACTION_GET_CONTENT).setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "video/*" }).addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true); try { startActivityForResult(i, PICK_MANY); } catch (ActivityNotFoundException e) { js("r", id, null); } });
        }
        @JavascriptInterface public void pickVideos(String id) { /* uno o varios videos a la vez */
            pickId = id; runOnUiThread(() -> { Intent i = new Intent(Intent.ACTION_GET_CONTENT).setType("video/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true); try { startActivityForResult(i, PICK_MANY); } catch (ActivityNotFoundException e) { js("r", id, null); } });
        }
        @JavascriptInterface public void pickMany(String id) {
            pickId = id;
            runOnUiThread(() -> { Intent i = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true); try { startActivityForResult(i, PICK_MANY); } catch (ActivityNotFoundException e) { js("r", id, null); } });
        }
        /* Convierte un video que el WebView no puede abrir (HEVC HDR de 10 bits, por ejemplo) a H.264 normal, con los colores pasados a SDR */
        @JavascriptInterface public void convertVideo(String id, String url) {
            int i = url.indexOf("media/"); Uri m = i < 0 ? null : media.get(url.substring(i + 6).replaceAll("[?#].*$", ""));
            if (m == null) { js("r", id, null); return; }
            runOnUiThread(() -> convertTry(id, m, 0));
        }
        @JavascriptInterface public void pickType(String id, String mime) {
            pickId = id;
            runOnUiThread(() -> { Intent i = new Intent(Intent.ACTION_GET_CONTENT).setType(mime).addCategory(Intent.CATEGORY_OPENABLE); try { startActivityForResult(i, PICK); } catch (ActivityNotFoundException e) { js("r", id, null); } });
        }
        @JavascriptInterface public boolean begin(String id, String name, String mime, String mode) {
            try { Job j = new Job(); j.id = id; j.name = name.replaceAll("[^\\w.\\-]", "_"); j.mime = mime; j.mode = mode; File dir = new File(getCacheDir(), "salida_" + System.nanoTime()); dir.mkdirs(); j.file = new File(dir, j.name); j.out = new FileOutputStream(j.file); job = j; return true; }
            catch (IOException e) { Log.e("Revelado", "begin", e); return false; }
        }
        @JavascriptInterface public boolean chunk(String b64) { try { job.out.write(Base64.decode(b64, Base64.DEFAULT)); return true; } catch (Exception e) { Log.e("Revelado", "chunk", e); return false; } }
        @JavascriptInterface public void end() {
            final Job j = job; job = null;
            io.execute(() -> {
                try {
                    j.out.close();
                    if (j.mode.equals("as")) { asJob = j; runOnUiThread(() -> { try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(j.mime).putExtra(Intent.EXTRA_TITLE, j.name), SAVE_AS); } catch (ActivityNotFoundException e) { js("r", j.id, "error"); } }); return; }
                    Uri u = store(j);
                    drop(j);
                    if (j.mode.equals("share")) { Intent s = new Intent(Intent.ACTION_SEND).setType(j.mime).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); s.setClipData(ClipData.newRawUri(j.name, u)); runOnUiThread(() -> startActivity(Intent.createChooser(s, "Compartir"))); }
                    js("r", j.id, "ok");
                } catch (Exception e) { Log.e("Revelado", "guardar", e); drop(j); js("r", j.id, "error"); }
            });
        }
        @JavascriptInterface public void install(String url) {
            if (!url.toLowerCase().startsWith(RELEASES)) { js("upd", "error", "Dirección no válida"); return; }
            if (!getPackageManager().canRequestPackageInstalls()) {
                updateUrl = url;
                runOnUiThread(() -> startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())), SOURCES));
                return;
            }
            io.execute(() -> update(url));
        }
    }

    private void drop(Job j) { j.file.delete(); File p = j.file.getParentFile(); if (p != null) p.delete(); }

    // Video por partes: el reproductor y el lector de MP4 piden rangos de bytes (no se carga el archivo entero).
    /* El video elegido se copia una vez a la caché: algunos (Google Fotos, nube) llegan como un flujo que no deja saltar a otra parte, y el WebView necesita saltar */
    private final Map<String, Object> vidLocks = new java.util.concurrent.ConcurrentHashMap<>();
    /* videos de proyectos guardados: una copia propia de la app, que sigue estando aunque se reinicie el teléfono */
    private Uri keepUri(String n) { if (!n.matches("[0-9a-f]{1,16}\\.mp4")) return null; File f = new File(new File(getFilesDir(), "proj"), n); return f.exists() ? Uri.fromFile(f) : null; }
    private File vidFile(Uri m) throws IOException {
        if ("file".equals(m.getScheme()) && m.getPath() != null && m.getPath().startsWith(new File(getFilesDir(), "proj").getPath())) return new File(m.getPath()); /* copia propia de un proyecto: no hace falta copiarla de nuevo */
        String key = Integer.toHexString(m.toString().hashCode()); File dir = new File(getCacheDir(), "vid"); dir.mkdirs(); File f = new File(dir, key + ".bin");
        synchronized (vidLocks.computeIfAbsent(key, k -> new Object())) {
            if (f.exists() && f.length() > 0) { f.setLastModified(System.currentTimeMillis()); return f; }
            File[] old = dir.listFiles(); if (old != null && old.length >= 4) { java.util.Arrays.sort(old, (a, b) -> Long.compare(a.lastModified(), b.lastModified())); for (int i = 0; i < old.length - 3; i++) old[i].delete(); }
            File tmp = new File(dir, key + ".part");
            try (InputStream in = getContentResolver().openInputStream(m); java.io.OutputStream out = new java.io.FileOutputStream(tmp)) { if (in == null) throw new IOException("sin archivo"); byte[] b = new byte[1 << 20]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); }
            if (!tmp.renameTo(f)) throw new IOException("no se pudo copiar el video");
            return f;
        }
    }
    /* modos para pasar HDR a normal, del mejor al más simple: OpenGL (no todos los teléfonos), el decodificador del teléfono, o leerlo como si fuera normal */
    private static final int[] HDR_MODES = { androidx.media3.transformer.Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL, androidx.media3.transformer.Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_MEDIACODEC, androidx.media3.transformer.Composition.HDR_MODE_EXPERIMENTAL_FORCE_INTERPRET_HDR_AS_SDR };
    private void convertTry(String id, Uri m, int k) {
        try {
            File dir = new File(getCacheDir(), "conv"); dir.mkdirs(); File[] old = dir.listFiles(); if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 86400000L) f.delete();
            final File out = new File(dir, UUID.randomUUID() + ".mp4");
            androidx.media3.transformer.Transformer t = new androidx.media3.transformer.Transformer.Builder(this)
                .setVideoMimeType(androidx.media3.common.MimeTypes.VIDEO_H264).setAudioMimeType(androidx.media3.common.MimeTypes.AUDIO_AAC)
                .addListener(new androidx.media3.transformer.Transformer.Listener() {
                    @Override public void onCompleted(androidx.media3.transformer.Composition c, androidx.media3.transformer.ExportResult r) { Log.i("Revelado", "video convertido, modo " + k); js("r", id, expose(Uri.fromFile(out))); }
                    @Override public void onError(androidx.media3.transformer.Composition c, androidx.media3.transformer.ExportResult r, androidx.media3.transformer.ExportException e) { Log.e("Revelado", "convertir video, modo " + k, e); out.delete(); if (k + 1 < HDR_MODES.length * 2) runOnUiThread(() -> convertTry(id, m, k + 1)); else js("r", id, null); }
                }).build();
            androidx.media3.transformer.EditedMediaItem.Builder ib = new androidx.media3.transformer.EditedMediaItem.Builder(androidx.media3.common.MediaItem.fromUri(m));
            if ((k & 1) == 0) { /* primero se prueba achicando a 1080 del lado corto y a 30 cuadros por segundo: un video 4K de 60 cuadros tarda 8 veces más en leerse al editar y grabar; si falla, se convierte sin achicar */
                int sw = 0, sh = 0; android.media.MediaMetadataRetriever mr = new android.media.MediaMetadataRetriever(); try { mr.setDataSource(this, m); sw = Integer.parseInt(mr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)); sh = Integer.parseInt(mr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)); } catch (Exception ignored) { } finally { try { mr.release(); } catch (Exception ignored) { } }
                java.util.List<androidx.media3.common.Effect> fx = new java.util.ArrayList<>(); fx.add(androidx.media3.effect.FrameDropEffect.createDefaultFrameDropEffect(30f));
                int sm = Math.min(sw, sh); if (sm > 1080) { float sc = 1080f / sm; fx.add(new androidx.media3.effect.ScaleAndRotateTransformation.Builder().setScale(sc, sc).build()); }
                ib.setEffects(new androidx.media3.transformer.Effects(java.util.Collections.emptyList(), fx)); Log.i("Revelado", "convertir achicando " + sw + "x" + sh);
            }
            androidx.media3.transformer.EditedMediaItem item = ib.build();
            androidx.media3.transformer.Composition comp = new androidx.media3.transformer.Composition.Builder(new androidx.media3.transformer.EditedMediaItemSequence(java.util.Collections.singletonList(item))).setHdrMode(HDR_MODES[k >> 1]).build();
            t.start(comp, out.getAbsolutePath());
        } catch (Exception e) { Log.e("Revelado", "convertir video", e); if (k + 1 < HDR_MODES.length * 2) convertTry(id, m, k + 1); else js("r", id, null); }
    }
    private Uri songUri(String id) { return android.content.ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, Long.parseLong(id)); }
    private WebResourceResponse ranged(Uri m, WebResourceRequest r, Map<String, String> h) throws IOException { return ranged(m, false, r, h); }
    private WebResourceResponse ranged(Uri m, boolean direct, WebResourceRequest r, Map<String, String> h) throws IOException {
        String rg = r.getRequestHeaders().get("Range"); if (rg == null) rg = r.getRequestHeaders().get("range");
        /* se sirve desde la copia en caché: un archivo común, donde saltar a cualquier parte es confiable */ final android.os.ParcelFileDescriptor pfd = direct ? getContentResolver().openFileDescriptor(m, "r") : android.os.ParcelFileDescriptor.open(vidFile(m), android.os.ParcelFileDescriptor.MODE_READ_ONLY); if (pfd == null) throw new IOException("sin archivo");
        long len = pfd.getStatSize(); long a = 0, b = len - 1;
        if (rg != null && rg.startsWith("bytes=")) { String[] q = rg.substring(6).split("-", 2); try { if (!q[0].isEmpty()) a = Long.parseLong(q[0].trim()); if (q.length > 1 && !q[1].trim().isEmpty()) b = Math.min(len - 1, Long.parseLong(q[1].trim())); } catch (NumberFormatException e) { a = 0; b = len - 1; } }
        if (a > b || a >= len) { pfd.close(); h.put("Content-Range", "bytes */" + len); return new WebResourceResponse("text/plain", null, 416, "Range Not Satisfiable", h, new ByteArrayInputStream(new byte[0])); }
        /* el WebView saltea él mismo hasta el byte pedido: se entrega desde el principio y se corta en b (si saltáramos acá, se saltaría dos veces) */ java.io.FileInputStream fin = new java.io.FileInputStream(pfd.getFileDescriptor()); final long n = b - a + 1;
        final long total = b + 1; InputStream in = new java.io.FilterInputStream(fin) { long left = total;
            @Override public long skip(long k) throws IOException { long d = super.skip(Math.min(k, Math.max(0, left))); if (d > 0) left -= d; return d; }
            @Override public int read() throws IOException { if (left <= 0) return -1; int c = super.read(); if (c >= 0) left--; return c; }
            @Override public int read(byte[] x, int o, int l) throws IOException { if (left <= 0) return -1; int c = super.read(x, o, (int) Math.min(l, left)); if (c > 0) left -= c; return c; }
            @Override public void close() throws IOException { try { super.close(); } finally { pfd.close(); } } };
        String mt = getContentResolver().getType(m); if (mt == null) mt = direct ? "audio/mpeg" : "video/mp4";
        h.put("Accept-Ranges", "bytes"); h.put("Content-Length", String.valueOf(n));
        if (rg == null) return new WebResourceResponse(mt, null, 200, "OK", h, in);
        h.put("Content-Range", "bytes " + a + "-" + b + "/" + len); return new WebResourceResponse(mt, null, 206, "Partial Content", h, in);
    }
    private TextToSpeech tts; private boolean ttsOk, ttsReady; private final java.util.List<Runnable> ttsWait = new java.util.ArrayList<>(); private final Map<String, String> ttsCb = new java.util.concurrent.ConcurrentHashMap<>(); private final Map<String, File> ttsFiles = new java.util.concurrent.ConcurrentHashMap<>();
    private void ttsInit(Runnable then) {
        if (tts != null) { if (ttsReady) then.run(); else ttsWait.add(then); return; }
        ttsWait.add(then); tts = new TextToSpeech(this, st -> { ttsOk = st == TextToSpeech.SUCCESS; ttsReady = true; if (ttsOk) tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String u) { }
            @Override public void onDone(String u) { String cb = ttsCb.remove(u); File f = ttsFiles.get(u); if (cb != null) js("r", cb, f != null && f.length() > 44 ? BASE + "tts/" + u : null); }
            @Override public void onError(String u) { String cb = ttsCb.remove(u); if (cb != null) js("r", cb, null); } }); runOnUiThread(() -> { for (Runnable q : new java.util.ArrayList<>(ttsWait)) q.run(); ttsWait.clear(); }); });
    }
    private Uri store(Job j) throws IOException {
        boolean img = j.mime.matches("image/(jpeg|png|webp)"), vid = j.mime.startsWith("video/");
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, j.name); v.put(MediaStore.MediaColumns.MIME_TYPE, j.mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (img ? Environment.DIRECTORY_PICTURES : vid ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_DOWNLOADS) + "/Revelado"); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri u = getContentResolver().insert(img ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : vid ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (u == null) throw new IOException("MediaStore");
        try { copy(j.file, u); } catch (IOException e) { getContentResolver().delete(u, null, null); throw e; }
        v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); getContentResolver().update(u, v, null, null);
        return u;
    }

    private void copy(File f, Uri u) throws IOException {
        try (InputStream in = new FileInputStream(f); OutputStream o = getContentResolver().openOutputStream(u, "w")) { if (o == null) throw new IOException("destino"); pipe(in, o, null); }
    }

    private interface Progress { void at(long n); }
    private static void pipe(InputStream in, OutputStream o, Progress p) throws IOException { byte[] b = new byte[1 << 16]; int n; long t = 0; while ((n = in.read(b)) > 0) { o.write(b, 0, n); t += n; if (p != null) p.at(t); } }

    // ---------- actualización ----------
    private void update(String url) {
        PackageInstaller pi = getPackageManager().getPackageInstaller(); int sid = -1;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setInstanceFollowRedirects(true);
            if (c.getResponseCode() != 200) throw new IOException("respuesta " + c.getResponseCode());
            long total = c.getContentLengthLong();
            PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            sp.setAppPackageName(getPackageName());
            if (Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            sid = pi.createSession(sp);
            try (PackageInstaller.Session s = pi.openSession(sid)) {
                try (InputStream in = c.getInputStream(); OutputStream o = s.openWrite("revelado", 0, total > 0 ? total : -1)) {
                    final int[] last = {-1};
                    pipe(in, o, n -> { int q = total > 0 ? (int) (n * 100 / total) : 0; if (q != last[0]) { last[0] = q; js("upd", "pct", String.valueOf(q)); } });
                    s.fsync(o);
                }
                js("upd", "inst", null);
                PendingIntent p = PendingIntent.getBroadcast(this, sid, new Intent(this, InstallReceiver.class), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
                s.commit(p.getIntentSender());
            }
        } catch (Exception e) {
            Log.e("Revelado", "actualizar", e);
            if (sid >= 0) try { pi.abandonSession(sid); } catch (Exception ignored) { }
            js("upd", "error", "Falló la descarga. Revisá la conexión");
        }
    }

    private android.webkit.PermissionRequest micReq;
    // ---------- canciones del teléfono ----------
    private String audioPerm() { return android.os.Build.VERSION.SDK_INT >= 33 ? android.Manifest.permission.READ_MEDIA_AUDIO : android.Manifest.permission.READ_EXTERNAL_STORAGE; }
    private boolean audioOk() { return checkSelfPermission(audioPerm()) == android.content.pm.PackageManager.PERMISSION_GRANTED; }
    private volatile int songRun;
    private void listSongs() { /* fuera del hilo principal y de a tandas: con miles de canciones la pantalla no se traba */
        final int run = ++songRun; io.execute(() -> {
            String[] c = { MediaStore.Audio.Media._ID, MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST, MediaStore.Audio.Media.DURATION, MediaStore.Audio.Media.RELATIVE_PATH, MediaStore.Audio.Media.DISPLAY_NAME, MediaStore.Audio.Media.DATE_ADDED };
            try (android.database.Cursor q = getContentResolver().query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, c, MediaStore.Audio.Media.IS_MUSIC + "!=0", null, MediaStore.Audio.Media.TITLE + " COLLATE NOCASE")) {
                org.json.JSONArray a = new org.json.JSONArray();
                while (q != null && q.moveToNext()) { if (run != songRun) return; org.json.JSONArray e = new org.json.JSONArray(); e.put(q.getLong(0)); e.put(q.getString(1) == null ? "" : q.getString(1)); String ar = q.getString(2); e.put(ar == null || ar.equals("<unknown>") ? "" : ar); e.put(q.getLong(3)); e.put(q.getString(4) == null ? "" : q.getString(4)); e.put(q.getString(5) == null ? "" : q.getString(5)); e.put(q.getLong(6)); a.put(e);
                    if (a.length() >= 250) { js("mus", "part", a.toString()); a = new org.json.JSONArray(); } }
                if (a.length() > 0) js("mus", "part", a.toString()); js("mus", "end", null);
            } catch (Exception e) { Log.e("Revelado", "canciones", e); js("mus", "error", String.valueOf(e.getMessage())); }
        });
    }

    @Override public void onRequestPermissionsResult(int q, String[] p, int[] g) { super.onRequestPermissionsResult(q, p, g); if (q == 78) { if (audioOk()) listSongs(); else js("mus", "denied", shouldShowRequestPermissionRationale(audioPerm()) ? "" : "ajustes"); return; } if (q == 77 && micReq != null) { if (g.length > 0 && g[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) micReq.grant(new String[] { android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE }); else micReq.deny(); micReq = null; } }
    @Override protected void onActivityResult(int q, int r, Intent d) {
        super.onActivityResult(q, r, d);
        if (q == PICK) { String id = pickId; pickId = null; if (id != null) js("r", id, r == RESULT_OK && d != null && d.getData() != null ? expose(d.getData()) : null); }
        else if (q == PICK_MANY) { String id = pickId; pickId = null; if (id == null) return; StringBuilder b = new StringBuilder(); if (r == RESULT_OK && d != null) { ClipData c = d.getClipData(); if (c != null) for (int i = 0; i < c.getItemCount(); i++) { Uri u = c.getItemAt(i).getUri(); if (u != null) b.append(b.length() > 0 ? "\n" : "").append(tag(u)); } else if (d.getData() != null) b.append(tag(d.getData())); } js("r", id, b.length() == 0 ? null : b.toString()); }
        else if (q == SOURCES) { String u = updateUrl; updateUrl = null; if (u == null) return; if (getPackageManager().canRequestPackageInstalls()) io.execute(() -> update(u)); else js("upd", "error", "Para actualizar hay que permitir la instalación"); }
        else if (q == WA) { String cb = waCb; waCb = null; if (cb == null) return; String err = d != null ? d.getStringExtra("validation_error") : null; js("r", cb, r == RESULT_OK ? "ok" : err != null ? "error:" + err : "cancel"); }
        else if (q == SAVE_AS) { final Job j = asJob; asJob = null; if (j == null) return; if (r != RESULT_OK || d == null || d.getData() == null) { drop(j); js("r", j.id, "cancel"); return; } io.execute(() -> { try { copy(j.file, d.getData()); js("r", j.id, "ok"); } catch (IOException e) { js("r", j.id, "error"); } drop(j); }); }
    }
}
