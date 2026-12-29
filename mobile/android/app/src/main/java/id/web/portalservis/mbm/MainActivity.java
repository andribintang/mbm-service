package id.web.portalservis.mbm;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.view.View;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.io.File;

public class MainActivity extends BridgeActivity {

    private static final long SPLASH_MAX_MS = 6000;
    private static final long PHOTO_KEEP_MS = 24L * 60 * 60 * 1000;

    /**
     * Masih ada layar sebelumnya? Kedalaman layar mekanik disimpan web di history.state (MechanicApp.tsx);
     * halaman lain (/install, /dashboard/public) cukup mundur satu halaman.
     */
    private static final String CAN_GO_BACK_JS =
        "location.hostname!=='localhost' && ((history.state && history.state.mbmDepth > 1) || location.pathname !== '/')";

    private volatile boolean pageReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        if (bridge == null) return; // WebView tidak tersedia: BridgeActivity sudah menampilkan pesannya

        long start = SystemClock.elapsedRealtime();
        splash.setKeepOnScreenCondition(() -> !pageReady && SystemClock.elapsedRealtime() - start < SPLASH_MAX_MS);
        bridge.addWebViewListener(
            new WebViewListener() {
                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    pageReady = true;
                }

                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    // HP kehabisan memori (sering saat kamera terbuka): muat ulang, jangan sampai aplikasi tertutup paksa
                    recreate();
                    return true;
                }
            }
        );

        setupSystemBars();
        setupBackButton();
        setupDownloads();
        new Thread(this::deleteOldPhotos).start();
    }

    /** Konten web tidak boleh tertutup bilah status, tombol navigasi, atau keyboard. */
    private void setupSystemBars() {
        View content = findViewById(android.R.id.content);
        content.setBackground(new BarsBackground(ContextCompat.getColor(this, R.color.colorPrimary), 0xFFFFFFFF));
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return WindowInsetsCompat.CONSUMED;
        });
        // Setelah plugin SystemBars menerapkan gayanya: ikon navigasi gelap di atas latar putih
        content.post(() -> WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightNavigationBars(true));
    }

    private void setupBackButton() {
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    WebView web = bridge.getWebView();
                    web.evaluateJavascript(CAN_GO_BACK_JS, (result) -> {
                        if ("true".equals(result) && web.canGoBack()) web.goBack();
                        else moveTaskToBack(true); // seperti aplikasi lain: kembali ke layar utama HP, sesi tetap ada
                    });
                }
            }
        );
    }

    /** Berkas (termasuk APK pembaruan) diunduh lewat browser HP, yang mengurus izin pemasangan. */
    private void setupDownloads() {
        bridge.getWebView().setDownloadListener((url, userAgent, disposition, mime, length) -> {
            if (url.startsWith("https://")) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    return;
                } catch (ActivityNotFoundException ignored) {
                    // tidak ada browser: tampilkan pesan di bawah
                }
            }
            Toast.makeText(this, R.string.download_in_browser, Toast.LENGTH_LONG).show();
        });
    }

    /** Foto kamera hanya dipakai sekali saat dikirim ke server; jangan sampai menumpuk di memori HP. */
    private void deleteOldPhotos() {
        File dir = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
        File[] files = dir == null ? null : dir.listFiles();
        if (files == null) return;
        long limit = System.currentTimeMillis() - PHOTO_KEEP_MS;
        for (File f : files) if (f.lastModified() < limit) f.delete();
    }

    /** Warna di balik bilah sistem: merah di belakang bilah status, putih di belakang bilah navigasi. */
    private static class BarsBackground extends Drawable {

        private final Paint top = new Paint();
        private final Paint bottom = new Paint();

        BarsBackground(int topColor, int bottomColor) {
            top.setColor(topColor);
            bottom.setColor(bottomColor);
        }

        @Override
        public void draw(Canvas canvas) {
            android.graphics.Rect b = getBounds();
            canvas.drawRect(b.left, b.top, b.right, b.centerY(), top);
            canvas.drawRect(b.left, b.centerY(), b.right, b.bottom, bottom);
        }

        @Override
        public void setAlpha(int alpha) {}

        @Override
        public void setColorFilter(ColorFilter filter) {}

        @Override
        public int getOpacity() {
            return PixelFormat.OPAQUE;
        }
    }
}
