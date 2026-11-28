import { Capacitor, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export const ANDROID_EXPORT_FOLDER = 'TimetableGrid';

export interface SavedDownloadResult {
  uri: string;
  fileName: string;
  displayPath: string;
  mimeType: string;
  pageCount?: number;
}

export interface TimetablePrintNativePlugin {
  printHtml(options: {
    name: string;
    html: string;
    orientation: 'landscape' | 'portrait';
    paperSize?: 'A4' | 'Letter' | 'Legal';
    colorMode?: 'color' | 'monochrome';
  }): Promise<void>;
  saveToDownloads(options: {
    fileName: string;
    base64Data: string;
    mimeType: string;
    folder?: string;
  }): Promise<SavedDownloadResult>;
  saveHtmlAsPdf(options: {
    name: string;
    html: string;
    orientation: 'landscape' | 'portrait';
    pageCount?: number;
    folder?: string;
  }): Promise<SavedDownloadResult>;
  shareUri(options: {
    uri: string;
    mimeType: string;
    title?: string;
  }): Promise<void>;
}

export const TimetablePrintNative = registerPlugin<TimetablePrintNativePlugin>('TimetablePrint');

export function isAndroidDownloadsAvailable(): boolean {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('TimetablePrint')
  );
}

/**
 * Sanitize a filename so Android's filesystem and share intents handle it reliably.
 */
export function sanitizeFileName(name: string): string {
  const cleaned = (name || 'file')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[-_.]+/, '');
  return cleaned || 'TimetableGrid-export';
}

/**
 * Convert a Uint8Array to base64 in chunks (avoids call-stack overflow on large files).
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Convert a Blob to a raw base64 string (without the data:...;base64, prefix).
 */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

function isUserCancelError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '').toLowerCase();
  const name = String((err as Error)?.name || '').toLowerCase();
  return name === 'aborterror' || msg.includes('cancel') || msg.includes('dismiss');
}

/**
 * Save a base64 payload directly into Android's Downloads/TimetableGrid/ folder.
 * Returns SavedDownloadResult on Android when the native plugin is available, or null otherwise.
 */
export async function saveBase64ToAndroidDownloads(options: {
  base64Data: string;
  fileName: string;
  mimeType: string;
  folder?: string;
}): Promise<SavedDownloadResult | null> {
  if (!isAndroidDownloadsAvailable()) {
    return null;
  }
  return TimetablePrintNative.saveToDownloads({
    fileName: options.fileName,
    base64Data: options.base64Data,
    mimeType: options.mimeType,
    folder: options.folder || ANDROID_EXPORT_FOLDER
  });
}

/**
 * Save a Blob directly into Android's Downloads/TimetableGrid/ folder.
 */
export async function saveBlobToAndroidDownloads(
  blob: Blob,
  fileName: string,
  mimeType?: string
): Promise<SavedDownloadResult | null> {
  if (!isAndroidDownloadsAvailable()) {
    return null;
  }
  const base64Data = await blobToBase64(blob);
  return saveBase64ToAndroidDownloads({
    base64Data,
    fileName,
    mimeType: mimeType || blob.type || 'application/octet-stream',
    folder: ANDROID_EXPORT_FOLDER
  });
}

/**
 * Open Android's native share chooser for a file already saved in Downloads/TimetableGrid/.
 */
export async function shareSavedDownload(saved: SavedDownloadResult, title?: string): Promise<void> {
  if (isAndroidDownloadsAvailable()) {
    try {
      await TimetablePrintNative.shareUri({
        uri: saved.uri,
        mimeType: saved.mimeType,
        title: title || saved.fileName
      });
      return;
    } catch (err) {
      if (isUserCancelError(err)) return;
      console.warn('shareUri failed, falling back to Capacitor Share:', err);
    }
  }
  try {
    await Share.share({
      title: title || saved.fileName,
      url: saved.uri,
      dialogTitle: title || saved.fileName
    });
  } catch (err) {
    if (!isUserCancelError(err)) {
      throw err;
    }
  }
}

/**
 * Write a base64 file into Android's Cache directory and open the native Share sheet.
 * Returns 'shared' on success, 'cancelled' if the user dismissed the share sheet.
 */
export async function shareNativeBase64File(options: {
  base64Data: string;
  fileName: string;
  title?: string;
  text?: string;
  dialogTitle?: string;
}): Promise<'shared' | 'cancelled'> {
  const safeName = sanitizeFileName(options.fileName);

  const written = await Filesystem.writeFile({
    path: safeName,
    data: options.base64Data,
    directory: Directory.Cache,
    recursive: true
  });

  let uri = written.uri;
  if (!uri) {
    const resolved = await Filesystem.getUri({
      path: safeName,
      directory: Directory.Cache
    });
    uri = resolved.uri;
  }

  try {
    await Share.share({
      title: options.title || safeName,
      text: options.text,
      url: uri,
      dialogTitle: options.dialogTitle || options.title || 'Share or Save File'
    });
    return 'shared';
  } catch (err) {
    if (isUserCancelError(err)) {
      return 'cancelled';
    }
    throw err;
  }
}

/**
 * Platform-aware file save/share (opens native Share sheet on native platforms,
 * or triggers a standard <a download> blob download on web browsers).
 */
export async function saveOrShareBlob(
  blob: Blob,
  fileName: string,
  options?: { title?: string; text?: string; dialogTitle?: string }
): Promise<'native-shared' | 'web-downloaded' | 'cancelled'> {
  if (Capacitor.isNativePlatform()) {
    const base64Data = await blobToBase64(blob);
    const outcome = await shareNativeBase64File({
      base64Data,
      fileName,
      title: options?.title || fileName,
      text: options?.text,
      dialogTitle: options?.dialogTitle || 'Save or Share File'
    });
    return outcome === 'cancelled' ? 'cancelled' : 'native-shared';
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'web-downloaded';
}

export type SaveFileOutcome =
  | { kind: 'android-saved'; saved: SavedDownloadResult }
  | { kind: 'native-shared' }
  | { kind: 'web-downloaded' }
  | { kind: 'cancelled' };

/**
 * Direct "Save / Download" helper for user-initiated save buttons (PNG, JSON backups, etc.):
 * - On Android: saves directly into Downloads/TimetableGrid/ and returns the saved metadata.
 * - On other native platforms: opens the native share sheet.
 * - On web browsers: triggers a standard <a download> blob download.
 */
export async function saveBlobToDevice(
  blob: Blob,
  fileName: string,
  options?: { mimeType?: string; title?: string; text?: string; dialogTitle?: string }
): Promise<SaveFileOutcome> {
  if (isAndroidDownloadsAvailable()) {
    try {
      const saved = await saveBlobToAndroidDownloads(blob, fileName, options?.mimeType || blob.type);
      if (saved) {
        return { kind: 'android-saved', saved };
      }
    } catch (err) {
      console.warn('Direct Android Downloads save failed, falling back to share sheet:', err);
    }
  }

  const outcome = await saveOrShareBlob(blob, fileName, options);
  if (outcome === 'native-shared') return { kind: 'native-shared' };
  if (outcome === 'web-downloaded') return { kind: 'web-downloaded' };
  return { kind: 'cancelled' };
}
