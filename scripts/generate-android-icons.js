import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const combined = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createPng(width, height, drawFn) {
  const rowLength = width * 4 + 1;
  const rawData = Buffer.alloc(height * rowLength);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowLength;
    rawData[rowOffset] = 0; // Filter type None
    for (let x = 0; x < width; x++) {
      const pixelOffset = rowOffset + 1 + x * 4;
      const [r, g, b, a] = drawFn(x, y, width, height);
      rawData[pixelOffset] = r;
      rawData[pixelOffset + 1] = g;
      rawData[pixelOffset + 2] = b;
      rawData[pixelOffset + 3] = a;
    }
  }

  const deflated = zlib.deflateSync(rawData, { level: 6 });

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // Bit depth: 8
  ihdr[9] = 6; // Color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', deflated),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Draws the TimetableGrid icon (matches public/pwa-512x512.png and public/pwa-maskable-512x512.png).
 * mode: 'rounded' | 'circle' | 'adaptive-foreground'
 */
function drawIcon(x, y, w, h, mode) {
  const nx = x / w;
  const ny = y / h;

  // Emerald pine gradient (#1B4D3E to #2D7A58)
  const grad = nx * 0.4 + ny * 0.6;
  const bgR = Math.round(27 + grad * 18);
  const bgG = Math.round(77 + grad * 45);
  const bgB = Math.round(62 + grad * 26);

  if (mode === 'rounded') {
    const rx = Math.min(nx, 1 - nx) * w;
    const ry = Math.min(ny, 1 - ny) * h;
    const radius = w * 0.22;
    if (rx < radius && ry < radius) {
      const dist = Math.hypot(radius - rx, radius - ry);
      if (dist > radius) return [0, 0, 0, 0];
    }
  } else if (mode === 'circle') {
    const dx = nx - 0.5;
    const dy = ny - 0.5;
    if (dx * dx + dy * dy > 0.25) return [0, 0, 0, 0];
  }

  // Safe inner margin: adaptive foreground keeps content well within Android's 66/108 safe zone
  const safeMargin = mode === 'adaptive-foreground' ? 0.27 : mode === 'circle' ? 0.2 : 0.16;

  if (nx >= safeMargin && nx <= 1 - safeMargin && ny >= safeMargin && ny <= 1 - safeMargin) {
    const gx = (nx - safeMargin) / (1 - safeMargin * 2);
    const gy = (ny - safeMargin) / (1 - safeMargin * 2);

    // Header bar
    if (gy <= 0.22) {
      return [255, 255, 255, 245];
    }

    // 3x3 Timetable grid slots
    const col = Math.floor(gx * 3);
    const row = Math.floor((gy - 0.26) / 0.24);
    const inColMargin = (gx * 3) % 1 > 0.12 && (gx * 3) % 1 < 0.88;
    const inRowMargin = ((gy - 0.26) / 0.24) % 1 > 0.12 && ((gy - 0.26) / 0.24) % 1 < 0.88;

    if (row >= 0 && row < 3 && inColMargin && inRowMargin) {
      if (col === 1 && row === 1) {
        return [251, 240, 217, 245]; // Warm cream highlight cell
      }
      if (col === 2 && row === 0) {
        return [232, 240, 247, 245]; // Soft blue highlight cell
      }
      return [255, 255, 255, 235];
    }
  }

  return [bgR, bgG, bgB, 255];
}

/**
 * Draws a centered TimetableGrid splash screen on solid #1B4D3E background.
 */
function drawSplash(x, y, w, h) {
  const iconSize = Math.round(Math.min(w, h) * 0.28);
  const startX = Math.floor((w - iconSize) / 2);
  const startY = Math.floor((h - iconSize) / 2);
  const ix = x - startX;
  const iy = y - startY;

  if (ix >= 0 && ix < iconSize && iy >= 0 && iy < iconSize) {
    const [r, g, b, a] = drawIcon(ix, iy, iconSize, iconSize, 'rounded');
    if (a > 0) return [r, g, b, 255];
  }

  return [27, 77, 62, 255]; // #1B4D3E
}

const resDir = path.resolve('android', 'app', 'src', 'main', 'res');
if (!fs.existsSync(resDir)) {
  console.error('Android project not found at android/app/src/main/res. Run "npx cap add android" first.');
  process.exit(1);
}

const mipmapDensities = [
  { dir: 'mipmap-mdpi', launcher: 48, foreground: 108 },
  { dir: 'mipmap-hdpi', launcher: 72, foreground: 162 },
  { dir: 'mipmap-xhdpi', launcher: 96, foreground: 216 },
  { dir: 'mipmap-xxhdpi', launcher: 144, foreground: 324 },
  { dir: 'mipmap-xxxhdpi', launcher: 192, foreground: 432 },
];

for (const { dir, launcher, foreground } of mipmapDensities) {
  const outDir = path.join(resDir, dir);
  fs.mkdirSync(outDir, { recursive: true });

  fs.writeFileSync(
    path.join(outDir, 'ic_launcher.png'),
    createPng(launcher, launcher, (x, y, w, h) => drawIcon(x, y, w, h, 'rounded'))
  );
  fs.writeFileSync(
    path.join(outDir, 'ic_launcher_round.png'),
    createPng(launcher, launcher, (x, y, w, h) => drawIcon(x, y, w, h, 'circle'))
  );
  fs.writeFileSync(
    path.join(outDir, 'ic_launcher_foreground.png'),
    createPng(foreground, foreground, (x, y, w, h) => drawIcon(x, y, w, h, 'adaptive-foreground'))
  );
}

// Adaptive icon background color (#1B4D3E) & theme colors for status bar
const valuesDir = path.join(resDir, 'values');
fs.mkdirSync(valuesDir, { recursive: true });
fs.writeFileSync(
  path.join(valuesDir, 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1B4D3E</color>\n</resources>\n`
);
fs.writeFileSync(
  path.join(valuesDir, 'colors.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="colorPrimary">#1B4D3E</color>\n    <color name="colorPrimaryDark">#1B4D3E</color>\n    <color name="colorAccent">#2D7A58</color>\n</resources>\n`
);
fs.writeFileSync(
  path.join(valuesDir, 'styles.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.Light.DarkActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
        <item name="android:statusBarColor">#1B4D3E</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:statusBarColor">#1B4D3E</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>
</resources>
`
);

// Replace default Capacitor splash screens with TimetableGrid splash
const splashTargets = [
  { dir: 'drawable', w: 480, h: 320 },
  { dir: 'drawable-port-mdpi', w: 320, h: 480 },
  { dir: 'drawable-port-hdpi', w: 480, h: 800 },
  { dir: 'drawable-port-xhdpi', w: 720, h: 1280 },
  { dir: 'drawable-port-xxhdpi', w: 960, h: 1600 },
  { dir: 'drawable-port-xxxhdpi', w: 1280, h: 1920 },
  { dir: 'drawable-land-mdpi', w: 480, h: 320 },
  { dir: 'drawable-land-hdpi', w: 800, h: 480 },
  { dir: 'drawable-land-xhdpi', w: 1280, h: 720 },
  { dir: 'drawable-land-xxhdpi', w: 1600, h: 960 },
  { dir: 'drawable-land-xxxhdpi', w: 1920, h: 1280 },
];

for (const { dir, w, h } of splashTargets) {
  const outDir = path.join(resDir, dir);
  if (fs.existsSync(outDir)) {
    fs.writeFileSync(
      path.join(outDir, 'splash.png'),
      createPng(w, h, (x, y, width, height) => drawSplash(x, y, width, height))
    );
  }
}

// Generate native Android print & Downloads/TimetableGrid export plugin
const javaPkgDir = path.resolve('android', 'app', 'src', 'main', 'java', 'com', 'timetablegrid', 'app');
fs.mkdirSync(javaPkgDir, { recursive: true });

fs.writeFileSync(
  path.join(javaPkgDir, 'TimetablePrintPlugin.java'),
  `package com.timetablegrid.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintJob;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "TimetablePrint")
public class TimetablePrintPlugin extends Plugin {

    private WebView activePrintWebView;

    private interface StreamWriter {
        void write(OutputStream out) throws IOException;
    }

    private static class SavedFileResult {
        final String uri;
        final String fileName;
        final String displayPath;
        final String mimeType;

        SavedFileResult(String uri, String fileName, String displayPath, String mimeType) {
            this.uri = uri;
            this.fileName = fileName;
            this.displayPath = displayPath;
            this.mimeType = mimeType;
        }
    }

    private static String sanitizeSegment(String input, String fallback) {
        if (input == null) {
            return fallback;
        }
        String cleaned = input
            .replaceAll("[\\\\\\\\/:*?\\"<>|]+", "-")
            .replaceAll("\\\\s+", " ")
            .trim();
        while (cleaned.startsWith(".") || cleaned.startsWith("-")) {
            cleaned = cleaned.substring(1).trim();
        }
        return cleaned.isEmpty() ? fallback : cleaned;
    }

    private static String queryDisplayName(ContentResolver resolver, Uri uri, String fallback) {
        Cursor cursor = null;
        try {
            cursor = resolver.query(uri, new String[] { MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name;
                    }
                }
            }
        } catch (Exception ignored) {
            // Fall back to requested filename
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
        return fallback;
    }

    private static File uniqueFile(File dir, String fileName) {
        File candidate = new File(dir, fileName);
        if (!candidate.exists()) {
            return candidate;
        }
        int dot = fileName.lastIndexOf('.');
        String base = dot > 0 ? fileName.substring(0, dot) : fileName;
        String ext = dot > 0 ? fileName.substring(dot) : "";
        for (int i = 1; i < 500; i++) {
            File next = new File(dir, base + " (" + i + ")" + ext);
            if (!next.exists()) {
                return next;
            }
        }
        return new File(dir, base + "-" + System.currentTimeMillis() + ext);
    }

    private SavedFileResult writeToDownloadsFolder(
        Context context,
        String folderName,
        String rawFileName,
        String mimeType,
        StreamWriter writer
    ) throws IOException {
        String safeFolder = sanitizeSegment(folderName, "TimetableGrid");
        String safeFile = sanitizeSegment(rawFileName, "TimetableGrid-export");
        String resolvedMime = (mimeType == null || mimeType.trim().isEmpty())
            ? "application/octet-stream"
            : mimeType.trim();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = context.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeFile);
            values.put(MediaStore.MediaColumns.MIME_TYPE, resolvedMime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + safeFolder);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                throw new IOException("Could not create file in Downloads/" + safeFolder);
            }

            try {
                try (OutputStream out = resolver.openOutputStream(uri, "w")) {
                    if (out == null) {
                        throw new IOException("Could not open output stream for Downloads/" + safeFolder);
                    }
                    writer.write(out);
                    out.flush();
                }

                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(uri, done, null, null);

                String actualName = queryDisplayName(resolver, uri, safeFile);
                return new SavedFileResult(
                    uri.toString(),
                    actualName,
                    "Downloads/" + safeFolder + "/" + actualName,
                    resolvedMime
                );
            } catch (Exception ex) {
                try {
                    resolver.delete(uri, null, null);
                } catch (Exception ignored) {
                    // Ignore cleanup error
                }
                if (ex instanceof IOException) {
                    throw (IOException) ex;
                }
                throw new IOException("Failed writing file: " + ex.getMessage(), ex);
            }
        }

        // Android 7-9 (API 24-28): write into public Downloads/TimetableGrid, falling back to app Downloads if needed
        File publicDownloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File targetDir = new File(publicDownloads, safeFolder);
        boolean usedAppExternal = false;

        try {
            if (!targetDir.exists() && !targetDir.mkdirs()) {
                throw new IOException("Could not create directory");
            }
            File outFile = uniqueFile(targetDir, safeFile);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                writer.write(fos);
                fos.flush();
            }
            Uri contentUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                outFile
            );
            return new SavedFileResult(
                contentUri.toString(),
                outFile.getName(),
                "Downloads/" + safeFolder + "/" + outFile.getName(),
                resolvedMime
            );
        } catch (SecurityException | IOException primaryErr) {
            File appDownloads = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (appDownloads == null) {
                throw new IOException("Storage unavailable: " + primaryErr.getMessage(), primaryErr);
            }
            File fallbackDir = new File(appDownloads, safeFolder);
            if (!fallbackDir.exists()) {
                fallbackDir.mkdirs();
            }
            File outFile = uniqueFile(fallbackDir, safeFile);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                writer.write(fos);
                fos.flush();
            }
            usedAppExternal = true;
            Uri contentUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                outFile
            );
            String label = usedAppExternal
                ? "TimetableGrid/" + outFile.getName()
                : "Downloads/" + safeFolder + "/" + outFile.getName();
            return new SavedFileResult(contentUri.toString(), outFile.getName(), label, resolvedMime);
        }
    }

    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        final String base64Data = call.getString("base64Data");
        final String fileName = call.getString("fileName");
        final String mimeType = call.getString("mimeType", "application/octet-stream");
        final String folder = call.getString("folder", "TimetableGrid");

        if (base64Data == null || fileName == null || fileName.trim().isEmpty()) {
            call.reject("Missing base64Data or fileName");
            return;
        }

        final Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        new Thread(() -> {
            try {
                final byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                SavedFileResult saved = writeToDownloadsFolder(
                    context,
                    folder,
                    fileName,
                    mimeType,
                    out -> out.write(bytes)
                );

                JSObject ret = new JSObject();
                ret.put("uri", saved.uri);
                ret.put("fileName", saved.fileName);
                ret.put("displayPath", saved.displayPath);
                ret.put("mimeType", saved.mimeType);
                call.resolve(ret);
            } catch (Exception ex) {
                call.reject("Failed to save file: " + ex.getMessage(), ex);
            }
        }).start();
    }

    @PluginMethod
    public void saveHtmlAsPdf(PluginCall call) {
        final String html = call.getString("html");
        if (html == null || html.isEmpty()) {
            call.reject("Missing HTML content for PDF");
            return;
        }

        final String rawName = call.getString("name", "TimetableGrid");
        final String orientation = call.getString("orientation", "landscape");
        final String folder = call.getString("folder", "TimetableGrid");
        final int requestedPageCount = call.getInt("pageCount", 0);

        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        final boolean isPortrait = "portrait".equalsIgnoreCase(orientation);
        final int pageWidthPx = isPortrait ? 794 : 1123;
        final int pageHeightPx = isPortrait ? 1123 : 794;
        final int pdfWidthPt = isPortrait ? 595 : 842;
        final int pdfHeightPt = isPortrait ? 842 : 595;

        String cleanedBase = sanitizeSegment(rawName, "TimetableGrid");
        if (cleanedBase.toLowerCase().endsWith(".pdf")) {
            cleanedBase = cleanedBase.substring(0, cleanedBase.length() - 4).trim();
            if (cleanedBase.isEmpty()) {
                cleanedBase = "TimetableGrid";
            }
        }
        final String finalPdfName = cleanedBase + ".pdf";

        activity.runOnUiThread(() -> {
            try {
                final ViewGroup rootView = (ViewGroup) activity.getWindow().getDecorView();
                final WebView pdfWebView = new WebView(activity);
                pdfWebView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                pdfWebView.setBackgroundColor(Color.WHITE);
                pdfWebView.setInitialScale(100);
                pdfWebView.setVerticalScrollBarEnabled(false);
                pdfWebView.setHorizontalScrollBarEnabled(false);
                pdfWebView.setFocusable(false);
                pdfWebView.setClickable(false);
                pdfWebView.setTranslationX(100000f);

                WebSettings settings = pdfWebView.getSettings();
                settings.setJavaScriptEnabled(false);
                settings.setAllowFileAccess(false);
                settings.setAllowContentAccess(false);
                settings.setLoadsImagesAutomatically(true);
                settings.setUseWideViewPort(true);
                settings.setLoadWithOverviewMode(false);
                settings.setTextZoom(100);

                FrameLayout.LayoutParams initialLp = new FrameLayout.LayoutParams(pageWidthPx, pageHeightPx);
                rootView.addView(pdfWebView, initialLp);

                final AtomicBoolean handled = new AtomicBoolean(false);
                final Runnable cleanupWebView = () -> {
                    try {
                        if (pdfWebView.getParent() instanceof ViewGroup) {
                            ((ViewGroup) pdfWebView.getParent()).removeView(pdfWebView);
                        }
                        pdfWebView.stopLoading();
                        pdfWebView.destroy();
                    } catch (Exception ignored) {
                        // Ignore WebView teardown issues
                    }
                };

                pdfWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        if (!handled.compareAndSet(false, true)) {
                            return;
                        }

                        view.postDelayed(() -> {
                            try {
                                int measuredPages = requestedPageCount > 0
                                    ? requestedPageCount
                                    : Math.max(1, (int) Math.ceil(Math.max(1, view.getContentHeight() - 16) / (double) pageHeightPx));
                                final int totalPages = Math.max(1, Math.min(measuredPages, 80));
                                final int totalHeightPx = totalPages * pageHeightPx;

                                ViewGroup.LayoutParams lp = view.getLayoutParams();
                                if (lp != null) {
                                    lp.width = pageWidthPx;
                                    lp.height = totalHeightPx;
                                    view.setLayoutParams(lp);
                                }
                                int wSpec = View.MeasureSpec.makeMeasureSpec(pageWidthPx, View.MeasureSpec.EXACTLY);
                                int hSpec = View.MeasureSpec.makeMeasureSpec(totalHeightPx, View.MeasureSpec.EXACTLY);
                                view.measure(wSpec, hSpec);
                                view.layout(0, 0, pageWidthPx, totalHeightPx);
                                view.invalidate();

                                view.postDelayed(() -> {
                                    final PdfDocument document = new PdfDocument();
                                    try {
                                        float scaleX = (float) pdfWidthPt / (float) pageWidthPx;
                                        float scaleY = (float) pdfHeightPt / (float) pageHeightPx;

                                        for (int p = 0; p < totalPages; p++) {
                                            PdfDocument.PageInfo pageInfo = new PdfDocument.PageInfo.Builder(
                                                pdfWidthPt,
                                                pdfHeightPt,
                                                p + 1
                                            ).create();
                                            PdfDocument.Page page = document.startPage(pageInfo);
                                            Canvas canvas = page.getCanvas();
                                            canvas.drawColor(Color.WHITE);
                                            int saveCount = canvas.save();
                                            canvas.scale(scaleX, scaleY);
                                            canvas.translate(0f, -(p * pageHeightPx));
                                            view.draw(canvas);
                                            canvas.restoreToCount(saveCount);
                                            document.finishPage(page);
                                        }

                                        cleanupWebView.run();

                                        final Context appContext = activity.getApplicationContext();
                                        new Thread(() -> {
                                            try {
                                                SavedFileResult saved = writeToDownloadsFolder(
                                                    appContext,
                                                    folder,
                                                    finalPdfName,
                                                    "application/pdf",
                                                    document::writeTo
                                                );

                                                JSObject ret = new JSObject();
                                                ret.put("uri", saved.uri);
                                                ret.put("fileName", saved.fileName);
                                                ret.put("displayPath", saved.displayPath);
                                                ret.put("mimeType", saved.mimeType);
                                                ret.put("pageCount", totalPages);
                                                call.resolve(ret);
                                            } catch (Exception writeEx) {
                                                call.reject("Could not save PDF: " + writeEx.getMessage(), writeEx);
                                            } finally {
                                                document.close();
                                            }
                                        }).start();
                                    } catch (Exception drawEx) {
                                        document.close();
                                        cleanupWebView.run();
                                        call.reject("Could not render PDF pages: " + drawEx.getMessage(), drawEx);
                                    }
                                }, 180);
                            } catch (Exception layoutEx) {
                                cleanupWebView.run();
                                call.reject("Could not measure PDF layout: " + layoutEx.getMessage(), layoutEx);
                            }
                        }, 280);
                    }
                });

                pdfWebView.loadDataWithBaseURL("about:blank", html, "text/html", "UTF-8", null);
            } catch (Exception ex) {
                call.reject("Failed to start PDF export: " + ex.getMessage(), ex);
            }
        });
    }

    @PluginMethod
    public void shareUri(PluginCall call) {
        final String uriStr = call.getString("uri");
        if (uriStr == null || uriStr.trim().isEmpty()) {
            call.reject("Missing URI to share");
            return;
        }

        final String mimeType = call.getString("mimeType", "*/*");
        final String title = call.getString("title", "Share file");

        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                Uri parsedUri = Uri.parse(uriStr);
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType(mimeType != null && !mimeType.trim().isEmpty() ? mimeType : "*/*");
                sendIntent.putExtra(Intent.EXTRA_STREAM, parsedUri);
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
                sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                sendIntent.setClipData(ClipData.newRawUri(title, parsedUri));

                Intent chooser = Intent.createChooser(sendIntent, title);
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                activity.startActivity(chooser);
                call.resolve();
            } catch (Exception ex) {
                call.reject("Could not share file: " + ex.getMessage(), ex);
            }
        });
    }

    @PluginMethod
    public void printHtml(PluginCall call) {
        final String html = call.getString("html");
        if (html == null || html.isEmpty()) {
            call.reject("Missing HTML content to print");
            return;
        }

        final String name = call.getString("name", "TimetableGrid");
        final String orientation = call.getString("orientation", "landscape");
        final String paperSize = call.getString("paperSize", "A4");
        final String colorMode = call.getString("colorMode", "color");

        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                final WebView webView = new WebView(activity);
                activePrintWebView = webView;

                WebSettings settings = webView.getSettings();
                settings.setJavaScriptEnabled(false);
                settings.setAllowFileAccess(false);
                settings.setAllowContentAccess(false);
                settings.setLoadsImagesAutomatically(true);

                final AtomicBoolean printed = new AtomicBoolean(false);
                webView.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        if (!printed.compareAndSet(false, true)) {
                            return;
                        }
                        try {
                            PrintManager printManager = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                            if (printManager == null) {
                                call.reject("Android PrintManager unavailable");
                                return;
                            }

                            PrintAttributes.MediaSize baseSize = PrintAttributes.MediaSize.ISO_A4;
                            if ("Letter".equalsIgnoreCase(paperSize)) {
                                baseSize = PrintAttributes.MediaSize.NA_LETTER;
                            } else if ("Legal".equalsIgnoreCase(paperSize)) {
                                baseSize = PrintAttributes.MediaSize.NA_LEGAL;
                            }

                            PrintAttributes.MediaSize orientedSize = "portrait".equalsIgnoreCase(orientation)
                                ? baseSize.asPortrait()
                                : baseSize.asLandscape();

                            int resolvedColorMode = "monochrome".equalsIgnoreCase(colorMode)
                                ? PrintAttributes.COLOR_MODE_MONOCHROME
                                : PrintAttributes.COLOR_MODE_COLOR;

                            PrintAttributes attributes = new PrintAttributes.Builder()
                                .setMediaSize(orientedSize)
                                .setColorMode(resolvedColorMode)
                                .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                                .build();

                            PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(name);
                            PrintJob job = printManager.print(name, adapter, attributes);
                            if (job == null) {
                                call.reject("Failed to open Android print dialog");
                                return;
                            }
                            call.resolve();
                        } catch (Exception ex) {
                            call.reject("Android print error: " + ex.getMessage(), ex);
                        }
                    }
                });

                webView.loadDataWithBaseURL("about:blank", html, "text/html", "UTF-8", null);
            } catch (Exception ex) {
                call.reject("Failed to prepare print view: " + ex.getMessage(), ex);
            }
        });
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'PeriodAlertScheduler.java'),
  `package com.timetablegrid.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;

public final class PeriodAlertScheduler {

    public static final String PREFS_NAME = "TimetableGridPeriodAlerts";
    public static final String KEY_ENABLED = "alerts_enabled";
    public static final String KEY_ALERTS_JSON = "alerts_json";
    public static final String CHANNEL_ID = "timetable_period_alerts";
    public static final String CHANNEL_NAME = "Period Alerts";
    public static final String ACTION_PERIOD_ALERT = "com.timetablegrid.app.ACTION_PERIOD_ALERT";
    public static final String PERMISSION_POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";

    private PeriodAlertScheduler() {}

    public static void ensureNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) {
                return;
            }
            NotificationChannel existing = manager.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Notifies you when your school period is starting with class and subject details.");
                channel.enableVibration(true);
                channel.enableLights(true);
                channel.setLightColor(0xFF1B4D3E);
                channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                manager.createNotificationChannel(channel);
            }
        }
    }

    public static boolean isNotificationPermissionGranted(Context context) {
        boolean channelEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= 33) {
            return channelEnabled &&
                ContextCompat.checkSelfPermission(context, PERMISSION_POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        }
        return channelEnabled;
    }

    public static boolean canScheduleExactAlarms(Context context) {
        if (Build.VERSION.SDK_INT >= 31) {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            return am != null && am.canScheduleExactAlarms();
        }
        return true;
    }

    public static boolean isEnabled(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_ENABLED, false);
    }

    public static int getStoredAlertCount(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, false)) {
            return 0;
        }
        String raw = prefs.getString(KEY_ALERTS_JSON, "[]");
        try {
            return new JSONArray(raw).length();
        } catch (Exception ignored) {
            return 0;
        }
    }

    public static long computeNextTriggerMillis(int calendarDayOfWeek, int hour, int minute, long nowMillis) {
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(nowMillis);
        cal.set(Calendar.DAY_OF_WEEK, calendarDayOfWeek);
        cal.set(Calendar.HOUR_OF_DAY, hour);
        cal.set(Calendar.MINUTE, minute);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);

        if (cal.getTimeInMillis() <= nowMillis + 5000L) {
            cal.add(Calendar.WEEK_OF_YEAR, 1);
        }
        return cal.getTimeInMillis();
    }

    private static PendingIntent buildAlarmPendingIntent(
        Context context,
        int id,
        int calendarDayOfWeek,
        int hour,
        int minute,
        String title,
        String body,
        String bigText,
        String subText
    ) {
        Intent intent = new Intent(context, PeriodAlertReceiver.class);
        intent.setAction(ACTION_PERIOD_ALERT);
        intent.putExtra("id", id);
        intent.putExtra("calendarDayOfWeek", calendarDayOfWeek);
        intent.putExtra("hour", hour);
        intent.putExtra("minute", minute);
        intent.putExtra("title", title != null ? title : "Period Alert");
        intent.putExtra("body", body != null ? body : "");
        intent.putExtra("bigText", bigText != null ? bigText : "");
        intent.putExtra("subText", subText != null ? subText : "");

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, id, intent, flags);
    }

    public static void cancelExistingAlarms(Context context) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            return;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ALERTS_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                int id = item.optInt("id", -1);
                if (id < 0) continue;
                Intent intent = new Intent(context, PeriodAlertReceiver.class);
                intent.setAction(ACTION_PERIOD_ALERT);
                int flags = PendingIntent.FLAG_NO_CREATE;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    flags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent existing = PendingIntent.getBroadcast(context, id, intent, flags);
                if (existing != null) {
                    alarmManager.cancel(existing);
                    existing.cancel();
                }
            }
        } catch (Exception ignored) {
            // Ignore malformed prior JSON
        }
    }

    public static boolean scheduleSingleAlarm(
        Context context,
        int id,
        int calendarDayOfWeek,
        int hour,
        int minute,
        String title,
        String body,
        String bigText,
        String subText
    ) {
        if (calendarDayOfWeek < Calendar.SUNDAY || calendarDayOfWeek > Calendar.SATURDAY) {
            return false;
        }
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
            return false;
        }
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            return false;
        }

        long triggerAt = computeNextTriggerMillis(calendarDayOfWeek, hour, minute, System.currentTimeMillis());
        PendingIntent pi = buildAlarmPendingIntent(
            context,
            id,
            calendarDayOfWeek,
            hour,
            minute,
            title,
            body,
            bigText,
            subText
        );

        try {
            if (Build.VERSION.SDK_INT >= 31) {
                if (alarmManager.canScheduleExactAlarms()) {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                } else {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else {
                alarmManager.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            }
            return true;
        } catch (SecurityException se) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                } else {
                    alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                }
                return true;
            } catch (Exception ignored) {
                return false;
            }
        } catch (Exception ignored) {
            return false;
        }
    }

    public static int saveAndSchedule(Context context, boolean enabled, JSONArray alerts) {
        cancelExistingAlarms(context);

        JSONArray safeAlerts = alerts != null ? alerts : new JSONArray();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean(KEY_ENABLED, enabled)
            .putString(KEY_ALERTS_JSON, enabled ? safeAlerts.toString() : "[]")
            .apply();

        if (!enabled) {
            return 0;
        }

        ensureNotificationChannel(context);

        int scheduled = 0;
        for (int i = 0; i < safeAlerts.length(); i++) {
            JSONObject obj = safeAlerts.optJSONObject(i);
            if (obj == null) continue;
            int id = obj.optInt("id", 1000 + i);
            int dayOfWeek = obj.optInt("calendarDayOfWeek", -1);
            int hour = obj.optInt("hour", -1);
            int minute = obj.optInt("minute", -1);
            String title = obj.optString("title", "Period Alert");
            String body = obj.optString("body", "");
            String bigText = obj.optString("bigText", body);
            String subText = obj.optString("subText", "");
            if (scheduleSingleAlarm(context, id, dayOfWeek, hour, minute, title, body, bigText, subText)) {
                scheduled++;
            }
        }
        return scheduled;
    }

    public static int rescheduleFromPrefs(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, false)) {
            return 0;
        }
        String raw = prefs.getString(KEY_ALERTS_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            return saveAndSchedule(context, true, arr);
        } catch (Exception ignored) {
            return 0;
        }
    }

    public static boolean showNotification(
        Context context,
        int id,
        String title,
        String body,
        String bigText,
        String subText
    ) {
        ensureNotificationChannel(context);
        if (!isNotificationPermissionGranted(context)) {
            return false;
        }

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(context, id, launchIntent, piFlags);

        String resolvedTitle = (title != null && !title.trim().isEmpty()) ? title : "Period Alert";
        String resolvedBody = body != null ? body : "";
        String resolvedBig = (bigText != null && !bigText.trim().isEmpty()) ? bigText : resolvedBody;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setColor(0xFF1B4D3E)
            .setContentTitle(resolvedTitle)
            .setContentText(resolvedBody)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(resolvedBig))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        if (subText != null && !subText.trim().isEmpty()) {
            builder.setSubText(subText);
        }

        try {
            NotificationManagerCompat.from(context).notify(id, builder.build());
            return true;
        } catch (SecurityException ignored) {
            return false;
        }
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'PeriodAlertReceiver.java'),
  `package com.timetablegrid.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class PeriodAlertReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }
        if (!PeriodAlertScheduler.isEnabled(context)) {
            return;
        }

        int id = intent.getIntExtra("id", 1000);
        int calendarDayOfWeek = intent.getIntExtra("calendarDayOfWeek", -1);
        int hour = intent.getIntExtra("hour", -1);
        int minute = intent.getIntExtra("minute", -1);
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        String bigText = intent.getStringExtra("bigText");
        String subText = intent.getStringExtra("subText");

        PeriodAlertScheduler.showNotification(context, id, title, body, bigText, subText);

        // Arm the same period alert for next week
        if (calendarDayOfWeek > 0 && hour >= 0 && minute >= 0) {
            PeriodAlertScheduler.scheduleSingleAlarm(
                context,
                id,
                calendarDayOfWeek,
                hour,
                minute,
                title,
                body,
                bigText,
                subText
            );
        }
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'PeriodAlertBootReceiver.java'),
  `package com.timetablegrid.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class PeriodAlertBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }
        String action = intent.getAction();
        if (
            Intent.ACTION_BOOT_COMPLETED.equals(action) ||
            Intent.ACTION_LOCKED_BOOT_COMPLETED.equals(action) ||
            Intent.ACTION_TIME_CHANGED.equals(action) ||
            Intent.ACTION_TIMEZONE_CHANGED.equals(action) ||
            Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
        ) {
            PeriodAlertScheduler.rescheduleFromPrefs(context);
        }
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'TimetableAlertsPlugin.java'),
  `package com.timetablegrid.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;

@CapacitorPlugin(
    name = "TimetableAlerts",
    permissions = {
        @Permission(alias = "notifications", strings = { PeriodAlertScheduler.PERMISSION_POST_NOTIFICATIONS })
    }
)
public class TimetableAlertsPlugin extends Plugin {

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("notificationsGranted", PeriodAlertScheduler.isNotificationPermissionGranted(context));
        ret.put("exactAlarmAllowed", PeriodAlertScheduler.canScheduleExactAlarms(context));
        ret.put("apiLevel", Build.VERSION.SDK_INT);
        ret.put("enabled", PeriodAlertScheduler.isEnabled(context));
        ret.put("scheduledCount", PeriodAlertScheduler.getStoredAlertCount(context));
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        PeriodAlertScheduler.ensureNotificationChannel(context);

        if (Build.VERSION.SDK_INT >= 33) {
            if (PeriodAlertScheduler.isNotificationPermissionGranted(context)) {
                JSObject ret = new JSObject();
                ret.put("granted", true);
                ret.put("exactAlarmAllowed", PeriodAlertScheduler.canScheduleExactAlarms(context));
                call.resolve(ret);
                return;
            }
            requestPermissionForAlias("notifications", call, "notificationsPermissionCallback");
            return;
        }

        JSObject ret = new JSObject();
        ret.put("granted", PeriodAlertScheduler.isNotificationPermissionGranted(context));
        ret.put("exactAlarmAllowed", PeriodAlertScheduler.canScheduleExactAlarms(context));
        call.resolve(ret);
    }

    @PermissionCallback
    private void notificationsPermissionCallback(PluginCall call) {
        Context context = getContext();
        boolean granted = context != null && PeriodAlertScheduler.isNotificationPermissionGranted(context);
        if (!granted && getPermissionState("notifications") == PermissionState.GRANTED && context != null) {
            granted = PeriodAlertScheduler.isNotificationPermissionGranted(context);
        }
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("exactAlarmAllowed", context != null && PeriodAlertScheduler.canScheduleExactAlarms(context));
        call.resolve(ret);
    }

    @PluginMethod
    public void syncSchedule(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        boolean enabled = call.getBoolean("enabled", false);
        JSArray jsAlerts = call.getArray("alerts");
        JSONArray alerts = jsAlerts != null ? jsAlerts : new JSONArray();

        int scheduledCount = PeriodAlertScheduler.saveAndSchedule(context, enabled, alerts);

        JSObject ret = new JSObject();
        ret.put("scheduledCount", scheduledCount);
        ret.put("exactAlarmAllowed", PeriodAlertScheduler.canScheduleExactAlarms(context));
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelAll(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        PeriodAlertScheduler.saveAndSchedule(context, false, new JSONArray());
        JSObject ret = new JSObject();
        ret.put("scheduledCount", 0);
        call.resolve(ret);
    }

    @PluginMethod
    public void sendTestNotification(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        String title = call.getString("title", "Period Alert Test");
        String body = call.getString("body", "Period notifications are active on your device.");
        String bigText = call.getString("bigText", body);
        String subText = call.getString("subText", "TimetableGrid Test");

        boolean shown = PeriodAlertScheduler.showNotification(context, 9901, title, body, bigText, subText);
        JSObject ret = new JSObject();
        ret.put("shown", shown);
        call.resolve(ret);
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= 31) {
                    intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                    intent.setData(Uri.parse("package:" + activity.getPackageName()));
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.parse("package:" + activity.getPackageName()));
                }
                activity.startActivity(intent);
                call.resolve();
            } catch (Exception ex) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    fallback.setData(Uri.parse("package:" + activity.getPackageName()));
                    activity.startActivity(fallback);
                    call.resolve();
                } catch (Exception inner) {
                    call.reject("Could not open alarm settings: " + inner.getMessage(), inner);
                }
            }
        });
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    intent.putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.parse("package:" + activity.getPackageName()));
                }
                activity.startActivity(intent);
                call.resolve();
            } catch (Exception ex) {
                call.reject("Could not open notification settings: " + ex.getMessage(), ex);
            }
        });
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'MainActivity.java'),
  `package com.timetablegrid.app;

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        WebView.enableSlowWholeDocumentDraw();
        registerPlugin(TimetablePrintPlugin.class);
        registerPlugin(TimetableAlertsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`
);

// Idempotently patch AndroidManifest.xml with period alert permissions and broadcast receivers
const manifestPath = path.resolve('android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  const requiredPermissions = [
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.SCHEDULE_EXACT_ALARM',
    'android.permission.RECEIVE_BOOT_COMPLETED',
  ];

  const missingPermissions = requiredPermissions
    .filter(perm => !manifest.includes(perm))
    .map(perm => `    <uses-permission android:name="${perm}" />`);

  if (missingPermissions.length > 0 && manifest.includes('<application')) {
    manifest = manifest.replace(
      '<application',
      `${missingPermissions.join('\n')}\n\n    <application`
    );
  }

  const receiverBlocks = [];
  if (!manifest.includes('PeriodAlertReceiver')) {
    receiverBlocks.push(
      `        <receiver\n` +
      `            android:name=".PeriodAlertReceiver"\n` +
      `            android:exported="false" />`
    );
  }
  if (!manifest.includes('PeriodAlertBootReceiver')) {
    receiverBlocks.push(
      `        <receiver\n` +
      `            android:name=".PeriodAlertBootReceiver"\n` +
      `            android:enabled="true"\n` +
      `            android:exported="true">\n` +
      `            <intent-filter>\n` +
      `                <action android:name="android.intent.action.BOOT_COMPLETED" />\n` +
      `                <action android:name="android.intent.action.LOCKED_BOOT_COMPLETED" />\n` +
      `                <action android:name="android.intent.action.TIME_SET" />\n` +
      `                <action android:name="android.intent.action.TIMEZONE_CHANGED" />\n` +
      `                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />\n` +
      `            </intent-filter>\n` +
      `        </receiver>`
    );
  }

  if (receiverBlocks.length > 0 && manifest.includes('</application>')) {
    manifest = manifest.replace(
      '</application>',
      `${receiverBlocks.join('\n')}\n    </application>`
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
}

console.log('TimetableGrid Android icons, theme, native print, Downloads/TimetableGrid export, and native Period Alerts plugin configured successfully.');



