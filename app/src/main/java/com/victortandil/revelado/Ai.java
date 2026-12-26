package com.victortandil.revelado;

import android.content.Context;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OnnxValue;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Corre los modelos con ONNX Runtime nativo, usando varios núcleos. Se llama siempre desde un único hilo. */
final class Ai {
    private final Context ctx;
    private final Map<String, OrtSession> sessions = new HashMap<>();
    private final Map<String, OnnxTensor> kept = new HashMap<>();

    Ai(Context c) { ctx = c; }

    static File modelFile(Context c, String name) { return new File(c.getFilesDir(), name + ".onnx"); }

    private OrtSession session(String name) throws Exception {
        OrtSession s = sessions.get(name);
        if (s != null) return s;
        OrtEnvironment env = OrtEnvironment.getEnvironment();
        try (OrtSession.SessionOptions o = new OrtSession.SessionOptions()) {
            o.setIntraOpNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() - 1)));
            o.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
            o.setMemoryPatternOptimization(false);
            o.setCPUArenaAllocator(false);
            File f = modelFile(ctx, name);
            if (f.exists()) s = env.createSession(f.getPath(), o);
            else s = env.createSession(asset(ctx, name), o);
        }
        sessions.put(name, s);
        return s;
    }

    /** Los modelos de más de 100 MB van partidos en .p0, .p1… (límite de GitHub) y se juntan al cargarlos. */
    private static byte[] asset(Context ctx, String name) throws Exception {
        // primero los recursos bajados una sola vez (files/packs), después los que vienen en el instalador
        File pd = new File(new File(ctx.getFilesDir(), "packs"), "ai"), whole = new File(pd, name + ".onnx");
        if (whole.isFile()) try (InputStream in = new java.io.FileInputStream(whole)) { return readAll(in); }
        if (new File(pd, name + ".onnx.p0").isFile()) { java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); for (int i = 0; ; i++) { File f = new File(pd, name + ".onnx.p" + i); if (!f.isFile()) break; try (InputStream q = new java.io.FileInputStream(f)) { o.write(readAll(q)); } } return o.toByteArray(); }
        try (InputStream in = ctx.getAssets().open("www/ai/" + name + ".onnx")) { return readAll(in); } catch (java.io.FileNotFoundException e) {
            java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); for (int i = 0; ; i++) { InputStream in; try { in = ctx.getAssets().open("www/ai/" + name + ".onnx.p" + i); } catch (java.io.FileNotFoundException f) { if (i == 0) throw e; break; } try (InputStream q = in) { o.write(readAll(q)); } } return o.toByteArray(); } }
    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream o = new ByteArrayOutputStream(Math.max(1 << 16, in.available())); byte[] b = new byte[1 << 16]; int n;
        while ((n = in.read(b)) > 0) o.write(b, 0, n);
        return o.toByteArray();
    }

    private void drop(String name) throws Exception { OrtSession s = sessions.remove(name); if (s != null) s.close(); }

    /** Devuelve los resultados seguidos, cada uno precedido por su largo en bytes. */
    byte[] run(JSONObject spec, byte[] data) throws Exception {
        JSONArray dr = spec.optJSONArray("drop");
        for (int i = 0; dr != null && i < dr.length(); i++) drop(dr.getString(i));
        OrtSession s = session(spec.getString("model"));
        OrtEnvironment env = OrtEnvironment.getEnvironment();
        List<String> in = new ArrayList<>(s.getInputNames()), outNames = new ArrayList<>(s.getOutputNames());
        Map<String, OnnxTensor> feeds = new LinkedHashMap<>(); List<OnnxTensor> mine = new ArrayList<>();
        OrtSession.Result res = null; boolean keepRes = false;
        try {
            JSONArray fs = spec.getJSONArray("feeds"); int p = 0;
            for (int i = 0; i < fs.length(); i++) {
                JSONObject f = fs.getJSONObject(i); String k = f.getString("k"); if (k.startsWith("#")) k = in.get(Integer.parseInt(k.substring(1)));
                if (f.has("ref")) { OnnxTensor t = kept.get(f.getString("ref")); if (t == null) throw new IllegalStateException("falta analizar la foto"); feeds.put(k, t); continue; }
                JSONArray dj = f.getJSONArray("dims"); long[] dims = new long[dj.length()]; for (int j = 0; j < dims.length; j++) dims[j] = dj.getLong(j);
                int len = f.getInt("len"); String ty = f.getString("t"); OnnxTensor t;
                if (ty.equals("img")) {
                    int C = (int) dims[1], n = len / C; JSONArray m = f.getJSONArray("mean"), sd = f.getJSONArray("std");
                    FloatBuffer fb = ByteBuffer.allocateDirect(len * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
                    float[] row = new float[n]; float[] lut = new float[256];
                    for (int c = 0; c < C; c++) { float a = (float) m.getDouble(c), b = (float) sd.getDouble(c); for (int v = 0; v < 256; v++) lut[v] = (v - a) / b; for (int j = 0; j < n; j++) row[j] = lut[data[p + c * n + j] & 255]; fb.put(row); }
                    fb.rewind(); t = OnnxTensor.createTensor(env, fb, dims);
                } else {
                    ByteBuffer bb = ByteBuffer.allocateDirect(len).order(ByteOrder.nativeOrder()); bb.put(data, p, len); bb.rewind();
                    t = ty.equals("u8") ? OnnxTensor.createTensor(env, bb, dims, ai.onnxruntime.OnnxJavaType.UINT8) : OnnxTensor.createTensor(env, bb.asFloatBuffer(), dims);
                }
                p += len; mine.add(t); feeds.put(k, t);
            }
            res = s.run(feeds);
            ByteArrayOutputStream out = new ByteArrayOutputStream(); JSONArray os = spec.getJSONArray("outs");
            for (int i = 0; i < os.length(); i++) {
                JSONObject o = os.getJSONObject(i); OnnxValue v = res.get(outNames.get(o.getInt("n"))).get(); OnnxTensor t = (OnnxTensor) v;
                if (o.has("keep")) {
                    FloatBuffer src = t.getFloatBuffer(), cp = ByteBuffer.allocateDirect(src.remaining() * 4).order(ByteOrder.nativeOrder()).asFloatBuffer(); cp.put(src); cp.rewind();
                    OnnxTensor old = kept.put(o.getString("keep"), OnnxTensor.createTensor(env, cp, t.getInfo().getShape())); if (old != null) old.close(); continue;
                }
                byte[] b;
                if (o.getString("t").equals("u8")) { ByteBuffer q = t.getByteBuffer(); b = new byte[q.remaining()]; q.get(b); }
                else { FloatBuffer q = t.getFloatBuffer(); ByteBuffer w = ByteBuffer.allocate(q.remaining() * 4).order(ByteOrder.LITTLE_ENDIAN); w.asFloatBuffer().put(q); b = w.array(); }
                out.write(ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(b.length).array()); out.write(b);
            }
            return out.toByteArray();
        } finally { if (res != null) res.close(); for (OnnxTensor t : mine) t.close(); }
    }

    void free() { try { for (OrtSession s : sessions.values()) s.close(); } catch (Exception ignored) { } sessions.clear(); for (OnnxTensor t : kept.values()) t.close(); kept.clear(); }
}
