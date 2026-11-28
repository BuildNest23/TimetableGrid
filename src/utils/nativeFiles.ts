import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * Sanitize a filename so Android's cache filesystem and share intents handle it reliably.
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
 * Platform-aware file save/share:
 * - On native Android (Capacitor): writes to Directory.Cache and opens the native Share sheet.
 * - On web browsers: triggers a standard <a download> blob download.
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
