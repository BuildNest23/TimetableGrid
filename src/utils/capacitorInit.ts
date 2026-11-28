import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

const STATUS_BAR_BG = '#1B4D3E';

/**
 * Configure native Android StatusBar at startup:
 * solid deep forest green bar sitting cleanly above the WebView (no overlap).
 */
export async function initNativeStatusBar(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: STATUS_BAR_BG });
    await StatusBar.setStyle({ style: Style.Dark });
  } catch (err) {
    console.warn('StatusBar configuration skipped:', err);
  }
}
