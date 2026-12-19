package br.com.paulo.player;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Parcel;

/**
 * Ativação pelo link: guarda o código do cliente que veio
 *  - da instalação pela Play Store (Install Referrer, "c=CODIGO"), ou
 *  - de um link mitreiptv://ativar?c=CODIGO aberto com o app já instalado.
 * O app web lê com MitreNative.refCode().
 */
public class Ref {
    private static final String P = "mitre_ref";

    public static void init(final Activity a) {
        try { handle(a, a.getIntent()); } catch (Throwable t) { }
        try { referrer(a); } catch (Throwable t) { }
    }

    public static void handle(Context c, Intent i) {
        if (i == null) return;
        Uri u = i.getData();
        if (u == null) return;
        String code = u.getQueryParameter("c");
        if (code != null && code.length() > 0) save(c, code);
    }

    public static String code(Context c) {
        try { return c.getSharedPreferences(P, 0).getString("code", ""); } catch (Throwable t) { return ""; }
    }

    public static void open(Activity a, String url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(i);
        } catch (Throwable t) { }
    }

    private static void save(Context c, String raw) {
        String code = raw.trim().toUpperCase();
        if (!code.matches("[A-Z0-9]{4,20}")) return;
        c.getSharedPreferences(P, 0).edit().putString("code", code).apply();
    }

    /** Lê uma única vez o "referrer" da Play Store, sem biblioteca extra (mesmo protocolo da Install Referrer API). */
    private static void referrer(final Context ctx) {
        final SharedPreferences sp = ctx.getSharedPreferences(P, 0);
        if (sp.getBoolean("refDone", false)) return;
        final Context app = ctx.getApplicationContext();
        Intent svc = new Intent("com.google.android.finsky.BIND_GET_INSTALL_REFERRER_SERVICE");
        svc.setComponent(new ComponentName("com.android.vending",
                "com.google.android.finsky.externalreferrer.GetInstallReferrerService"));
        ServiceConnection con = new ServiceConnection() {
            public void onServiceConnected(ComponentName n, IBinder b) {
                Parcel d = Parcel.obtain(), r = Parcel.obtain();
                try {
                    d.writeInterfaceToken("com.google.android.finsky.externalreferrer.IGetInstallReferrerService");
                    Bundle req = new Bundle();
                    req.putString("package_name", app.getPackageName());
                    d.writeInt(1);
                    req.writeToParcel(d, 0);
                    b.transact(1, d, r, 0);
                    r.readException();
                    if (r.readInt() != 0) {
                        Bundle res = Bundle.CREATOR.createFromParcel(r);
                        String ref = res.getString("install_referrer");
                        if (ref != null) {
                            String dec = Uri.decode(ref);
                            for (String part : dec.split("&")) {
                                if (part.startsWith("c=")) { save(app, part.substring(2)); break; }
                            }
                        }
                    }
                    sp.edit().putBoolean("refDone", true).apply();
                } catch (Throwable t) {
                } finally {
                    d.recycle(); r.recycle();
                    try { app.unbindService(this); } catch (Throwable t2) { }
                }
            }
            public void onServiceDisconnected(ComponentName n) { }
        };
        try {
            if (!app.bindService(svc, con, Context.BIND_AUTO_CREATE)) sp.edit().putBoolean("refDone", true).apply();
        } catch (Throwable t) { sp.edit().putBoolean("refDone", true).apply(); }
    }
}
