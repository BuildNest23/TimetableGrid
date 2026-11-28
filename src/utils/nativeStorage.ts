import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';

export const NATIVE_DATA_FILE = 'timetablegrid-data.json';
export const NATIVE_SCENARIOS_FILE = 'timetablegrid-scenarios.json';

export interface NativeStorageMetrics {
  /** Total bytes currently used by TimetableGrid app data on this device. */
  usedBytes: number;
  /** Available storage reported by the OS/WebView storage manager, if known. */
  deviceAvailableBytes: number | null;
  /** Number of saved scenarios stored on disk. */
  scenarioCount: number;
  /** Whether data is backed by native app filesystem (no 5 MB web cap). */
  isNativeFilesystem: boolean;
}

/**
 * Write UTF-8 JSON to Android's private app storage (Directory.Data).
 * Unlike browser localStorage (~5 MB cap), Directory.Data uses the phone's full internal storage.
 */
export async function writeNativeStore(fileName: string, content: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await Filesystem.writeFile({
      path: fileName,
      data: content,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true
    });
    return true;
  } catch (err) {
    console.warn(`Native store write failed (${fileName}):`, err);
    return false;
  }
}

/**
 * Read UTF-8 JSON from Android's private app storage (Directory.Data).
 */
export async function readNativeStore(fileName: string): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await Filesystem.readFile({
      path: fileName,
      directory: Directory.Data,
      encoding: Encoding.UTF8
    });
    return typeof res.data === 'string' ? res.data : null;
  } catch {
    return null;
  }
}

/**
 * Remove native app data files during a full factory reset.
 */
export async function clearNativeStore(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  for (const fileName of [NATIVE_DATA_FILE, NATIVE_SCENARIOS_FILE]) {
    try {
      await Filesystem.deleteFile({
        path: fileName,
        directory: Directory.Data
      });
    } catch {
      // File may not exist yet; ignore.
    }
  }
}

function utf8ByteLength(str: string): number {
  try {
    return new Blob([str]).size;
  } catch {
    return str.length * 2;
  }
}

/**
 * Measure actual TimetableGrid app storage used on native Android, plus available device space.
 */
export async function getNativeStorageMetrics(
  fallbackDataJson: string,
  scenarioCount: number
): Promise<NativeStorageMetrics> {
  let usedBytes = 0;

  if (Capacitor.isNativePlatform()) {
    let nativeBytes = 0;
    for (const fileName of [NATIVE_DATA_FILE, NATIVE_SCENARIOS_FILE]) {
      try {
        const info = await Filesystem.stat({
          path: fileName,
          directory: Directory.Data
        });
        if (typeof info.size === 'number' && info.size > 0) {
          nativeBytes += info.size;
        }
      } catch {
        // File not created yet
      }
    }

    // Add auxiliary localStorage entries (history, UI preferences) that aren't duplicated in Data files
    let auxLocalBytes = 0;
    let mainLocalBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const val = localStorage.getItem(key) || '';
        const sz = utf8ByteLength(key) + utf8ByteLength(val);
        if (key === 'universalTimetable' || key === 'utScenarios') {
          mainLocalBytes += sz;
        } else {
          auxLocalBytes += sz;
        }
      }
    } catch {
      // ignore
    }

    usedBytes = (nativeBytes > 0 ? nativeBytes : mainLocalBytes) + auxLocalBytes;
    if (usedBytes === 0 && fallbackDataJson) {
      usedBytes = utf8ByteLength(fallbackDataJson);
    }
  }

  let deviceAvailableBytes: number | null = null;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && est.quota > 50 * 1024 * 1024) {
        const used = typeof est.usage === 'number' ? est.usage : 0;
        deviceAvailableBytes = Math.max(0, est.quota - used);
      }
    }
  } catch {
    // ignore
  }

  return {
    usedBytes,
    deviceAvailableBytes,
    scenarioCount,
    isNativeFilesystem: Capacitor.isNativePlatform()
  };
}
