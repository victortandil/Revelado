package com.victortandil.revelado;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.UriMatcher;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.List;

/** Paquetes de stickers para WhatsApp, según el contrato público de WhatsApp (github.com/WhatsApp/stickers). */
public class StickerProvider extends ContentProvider {
    static final String TRAY = "bandeja.png";
    static String authority(Context c) { return c.getPackageName() + ".stickers"; }
    private UriMatcher m;

    @Override public boolean onCreate() {
        String a = authority(getContext()); m = new UriMatcher(UriMatcher.NO_MATCH);
        m.addURI(a, "metadata", 1); m.addURI(a, "metadata/*", 2); m.addURI(a, "stickers/*", 3); m.addURI(a, "stickers_asset/*/*", 4); return true;
    }

    // ---------- almacenamiento: files/wa/<paquete>/<archivo>, índice en preferencias ----------
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("wa", Context.MODE_PRIVATE); }
    static JSONArray packs(Context c) { try { return new JSONArray(prefs(c).getString("packs", "[]")); } catch (Exception e) { return new JSONArray(); } }
    static void savePacks(Context c, JSONArray p) { prefs(c).edit().putString("packs", p.toString()).apply(); }
    static File dir(Context c, String id) { File d = new File(new File(c.getFilesDir(), "wa"), id); d.mkdirs(); return d; }

    /** Agrega un sticker (WebP de 512×512) al último paquete con lugar; devuelve {id, name, count}. */
    static synchronized JSONObject add(Context c, byte[] webp, String emoji) throws Exception {
        JSONArray P = packs(c); JSONObject p = P.length() > 0 ? P.getJSONObject(P.length() - 1) : null;
        if (p == null || p.getJSONArray("files").length() >= 30) { if (P.length() >= 10) throw new Exception("Llegaste al máximo de 10 paquetes de 30 stickers"); int n = P.length() + 1; p = new JSONObject().put("id", "revelado" + n).put("name", n == 1 ? "Revelado" : "Revelado " + n).put("ver", 0).put("files", new JSONArray()).put("emojis", new JSONArray()); P.put(p); }
        String id = p.getString("id"), f = "s" + System.currentTimeMillis() + ".webp"; File d = dir(c, id);
        try (FileOutputStream o = new FileOutputStream(new File(d, f))) { o.write(webp); }
        p.getJSONArray("files").put(f); p.getJSONArray("emojis").put(emoji == null || emoji.isEmpty() ? "😀" : emoji); p.put("ver", p.getInt("ver") + 1);
        if (p.getJSONArray("files").length() == 1 || !new File(d, TRAY).exists()) tray(d, webp);
        savePacks(c, P); return new JSONObject().put("id", id).put("name", p.getString("name")).put("count", p.getJSONArray("files").length());
    }
    static synchronized void remove(Context c, String id, String file) throws Exception {
        JSONArray P = packs(c); for (int i = 0; i < P.length(); i++) { JSONObject p = P.getJSONObject(i); if (!p.getString("id").equals(id)) continue;
            JSONArray f = p.getJSONArray("files"), e = p.getJSONArray("emojis"), nf = new JSONArray(), ne = new JSONArray(); for (int k = 0; k < f.length(); k++) if (!f.getString(k).equals(file)) { nf.put(f.getString(k)); ne.put(e.optString(k, "😀")); }
            new File(dir(c, id), file).delete(); p.put("files", nf).put("emojis", ne).put("ver", p.getInt("ver") + 1);
            if (nf.length() > 0) { File d = dir(c, id); tray(d, java.nio.file.Files.readAllBytes(new File(d, nf.getString(0)).toPath())); } }
        savePacks(c, P);
    }
    static void tray(File d, byte[] webp) throws Exception {
        Bitmap b = BitmapFactory.decodeByteArray(webp, 0, webp.length); if (b == null) return; Bitmap t = Bitmap.createScaledBitmap(b, 96, 96, true);
        try (FileOutputStream o = new FileOutputStream(new File(d, TRAY))) { t.compress(Bitmap.CompressFormat.PNG, 100, o); } b.recycle(); t.recycle();
    }
    private JSONObject find(String id) { JSONArray P = packs(getContext()); for (int i = 0; i < P.length(); i++) { JSONObject p = P.optJSONObject(i); if (p != null && p.optString("id").equals(id)) return p; } return null; }

    // ---------- lo que consulta WhatsApp ----------
    private static final String[] META = { "sticker_pack_identifier", "sticker_pack_name", "sticker_pack_publisher", "sticker_pack_icon", "android_play_store_link", "ios_app_download_link", "sticker_pack_publisher_email", "sticker_pack_publisher_website", "sticker_pack_privacy_policy_website", "sticker_pack_license_agreement_website", "image_data_version", "whatsapp_will_not_cache_stickers", "animated_sticker_pack" };
    private void row(MatrixCursor c, JSONObject p) { c.addRow(new Object[] { p.optString("id"), p.optString("name"), "Revelado", TRAY, "", "", "", "", "", "", String.valueOf(p.optInt("ver")), 0, 0 }); }

    @Override public Cursor query(Uri uri, String[] proj, String sel, String[] args, String sort) {
        int k = m.match(uri); MatrixCursor c;
        if (k == 1) { c = new MatrixCursor(META); JSONArray P = packs(getContext()); for (int i = 0; i < P.length(); i++) { JSONObject p = P.optJSONObject(i); if (p != null && p.optJSONArray("files").length() >= 3) row(c, p); } }
        else if (k == 2) { c = new MatrixCursor(META); JSONObject p = find(uri.getLastPathSegment()); if (p != null) row(c, p); }
        else if (k == 3) { c = new MatrixCursor(new String[] { "sticker_file_name", "sticker_emoji", "sticker_accessibility_text" }); JSONObject p = find(uri.getLastPathSegment()); if (p != null) { JSONArray f = p.optJSONArray("files"), e = p.optJSONArray("emojis"); for (int i = 0; i < f.length(); i++) c.addRow(new Object[] { f.optString(i), e.optString(i, "😀"), "Sticker hecho con Revelado" }); } }
        else throw new IllegalArgumentException("URI desconocida: " + uri);
        c.setNotificationUri(getContext().getContentResolver(), uri); return c;
    }
    @Override public AssetFileDescriptor openAssetFile(Uri uri, String mode) {
        if (m.match(uri) != 4) return null; List<String> s = uri.getPathSegments(); if (s.size() != 3) return null; String id = s.get(1), f = s.get(2);
        JSONObject p = find(id); if (p == null || f.contains("/") || f.contains("..")) return null; boolean ok = f.equals(TRAY); JSONArray fs = p.optJSONArray("files"); for (int i = 0; !ok && i < fs.length(); i++) ok = fs.optString(i).equals(f); if (!ok) return null;
        try { File x = new File(dir(getContext(), id), f); return new AssetFileDescriptor(ParcelFileDescriptor.open(x, ParcelFileDescriptor.MODE_READ_ONLY), 0, x.length()); } catch (Exception e) { return null; }
    }
    @Override public String getType(Uri uri) {
        String a = authority(getContext()); switch (m.match(uri)) {
            case 1: return "vnd.android.cursor.dir/vnd." + a + ".metadata"; case 2: return "vnd.android.cursor.item/vnd." + a + ".metadata"; case 3: return "vnd.android.cursor.dir/vnd." + a + ".stickers";
            case 4: return uri.getLastPathSegment().endsWith(".png") ? "image/png" : "image/webp"; default: throw new IllegalArgumentException("URI desconocida: " + uri); }
    }
    @Override public Uri insert(Uri uri, ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
}
