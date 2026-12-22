package com.victortandil.revelado;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

// Entrega el instalador de la propia app para compartirlo (Quick Share, Bluetooth, WhatsApp...), sin copiarlo.
public class ApkProvider extends ContentProvider {
    @Override public boolean onCreate() { return true; }
    private File apk() { return new File(getContext().getApplicationInfo().sourceDir); }
    @Override public String getType(Uri u) { return "application/vnd.android.package-archive"; }
    @Override public Cursor query(Uri u, String[] proj, String sel, String[] args, String order) {
        if (proj == null) proj = new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        MatrixCursor c = new MatrixCursor(proj); Object[] row = new Object[proj.length]; String name = u.getLastPathSegment();
        for (int i = 0; i < proj.length; i++) row[i] = OpenableColumns.DISPLAY_NAME.equals(proj[i]) ? (name == null ? "Revelado.apk" : name) : OpenableColumns.SIZE.equals(proj[i]) ? apk().length() : null;
        c.addRow(row); return c;
    }
    @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new SecurityException("solo lectura");
        return ParcelFileDescriptor.open(apk(), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
