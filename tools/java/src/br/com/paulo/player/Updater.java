package br.com.paulo.player;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Atualizacao do app: baixa o APK novo e abre o instalador do Android. */
public class Updater implements Runnable {
    private final Activity act;
    private final String url;
    public static volatile String state = "idle";   // idle | baixando:NN | pronto | erro:...

    public Updater(Activity a, String u) { act = a; url = u; }

    public static int version(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode; }
        catch (Throwable t) { return 0; }
    }

    public static void start(Activity a, String u) {
        if (state.startsWith("baixando")) return;
        state = "baixando:0";
        new Thread(new Updater(a, u)).start();
    }

    private File target() {
        File dir = act.getExternalFilesDir(null);
        if (dir == null) dir = act.getCacheDir();
        return new File(dir, "mitre-update.apk");
    }

    public void run() {
        HttpURLConnection con = null;
        try {
            String u = url;
            for (int i = 0; i < 6; i++) {                       // segue redirecionamentos (GitHub)
                con = (HttpURLConnection) new URL(u).openConnection();
                con.setInstanceFollowRedirects(false);
                con.setConnectTimeout(20000);
                con.setReadTimeout(30000);
                int code = con.getResponseCode();
                if (code >= 300 && code < 400) { u = new URL(new URL(u), con.getHeaderField("Location")).toString(); con.disconnect(); continue; }
                if (code != 200) { state = "erro:http " + code; return; }
                break;
            }
            long total = con.getContentLength();
            File f = target();
            InputStream in = con.getInputStream();
            FileOutputStream out = new FileOutputStream(f);
            byte[] buf = new byte[65536];
            long got = 0; int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                got += n;
                if (total > 0) state = "baixando:" + (int) (got * 100 / total);
            }
            out.close(); in.close();
            f.setReadable(true, false);
            state = "pronto";
            final File ff = f;
            act.runOnUiThread(new Runnable() { public void run() { install(act, ff); } });
        } catch (Throwable t) {
            state = "erro:" + t.getClass().getSimpleName();
        } finally {
            if (con != null) try { con.disconnect(); } catch (Throwable t) { }
        }
    }

    static void install(Activity a, File f) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW);
            Uri uri;
            if (Build.VERSION.SDK_INT >= 24) {
                uri = androidx.core.content.FileProvider.getUriForFile(a, a.getPackageName() + ".mitreupdate", f);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                uri = Uri.fromFile(f);
            }
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(i);
        } catch (Throwable t) {
            state = "erro:install " + t.getClass().getSimpleName();
        }
    }
}
