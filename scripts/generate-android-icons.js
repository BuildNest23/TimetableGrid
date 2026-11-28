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

// Generate native Android print plugin with explicit PrintAttributes (A4 + orientation + Color)
const javaPkgDir = path.resolve('android', 'app', 'src', 'main', 'java', 'com', 'timetablegrid', 'app');
fs.mkdirSync(javaPkgDir, { recursive: true });

fs.writeFileSync(
  path.join(javaPkgDir, 'TimetablePrintPlugin.java'),
  `package com.timetablegrid.app;

import android.app.Activity;
import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintJob;
import android.print.PrintManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "TimetablePrint")
public class TimetablePrintPlugin extends Plugin {

    private WebView activePrintWebView;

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
  path.join(javaPkgDir, 'MainActivity.java'),
  `package com.timetablegrid.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TimetablePrintPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`
);

console.log('TimetableGrid Android icons, theme, and native print plugin configured successfully.');

