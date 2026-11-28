import React, { createContext, useContext, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { X, Copy, Download, MessageCircle, Share2, Check } from 'lucide-react';
import { useBackClose } from '../hooks/useBackClose';
import { useToast } from './ToastContext';
import {
  saveBlobToDevice,
  saveOrShareBlob,
  shareSavedDownload,
  type SaveFileOutcome
} from '../utils/nativeFiles';

export interface ShareFallbackPayload {
  title: string;
  subtitle?: string;
  /** Plain text for WhatsApp sharing and clipboard copy */
  text?: string;
  /** Optional Blob to save to device */
  fileBlob?: Blob;
  /** Filename used when saving fileBlob */
  fileName?: string;
}

interface ShareContextType {
  openShareFallback: (payload: ShareFallbackPayload) => void;
  /**
   * Share a text or share-friendly .txt file on mobile/desktop.
   * Uses navigator.share when available, falling back cleanly to ShareFallbackModal.
   */
  shareTextFile: (options: {
    title: string;
    subtitle?: string;
    text: string;
    fileName: string;
    mimeType?: string;
    whatsappText?: string;
  }) => Promise<void>;
  /**
   * Direct PNG download (Android Downloads/TimetableGrid/ or browser anchor download).
   */
  saveCanvasPng: (canvas: HTMLCanvasElement, fileName: string) => Promise<boolean>;
  /**
   * Share PNG image via AndroidShare / navigator.share, falling back to ShareFallbackModal.
   */
  shareCanvasPng: (options: {
    canvas: HTMLCanvasElement;
    fileName: string;
    title: string;
    fallbackText?: string;
  }) => Promise<boolean>;
}

const ShareContext = createContext<ShareContextType | null>(null);

export function triggerBlobDownload(
  blob: Blob,
  fileName: string,
  options?: { mimeType?: string; title?: string; text?: string }
): Promise<SaveFileOutcome> {
  return saveBlobToDevice(blob, fileName, options);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const ShareProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [payload, setPayload] = useState<ShareFallbackPayload | null>(null);
  const [copied, setCopied] = useState(false);
  const toast = useToast();

  const closeModal = useCallback(() => {
    setPayload(null);
    setCopied(false);
  }, []);

  useBackClose(payload !== null, closeModal);

  const openShareFallback = useCallback((next: ShareFallbackPayload) => {
    setCopied(false);
    setPayload(next);
  }, []);

  const saveCanvasPng = useCallback(async (canvas: HTMLCanvasElement, fileName: string): Promise<boolean> => {
    const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'));
    if (!blob) return false;

    if (Capacitor.isNativePlatform()) {
      const title = fileName.replace(/\.png$/i, '');
      const outcome = await saveBlobToDevice(blob, fileName, {
        mimeType: 'image/png',
        title,
        dialogTitle: 'Save or Share PNG'
      });
      if (outcome.kind === 'android-saved') {
        toast.success(`Saved to ${outcome.saved.displayPath}`, 5500, {
          label: 'Share',
          onClick: () => {
            void shareSavedDownload(outcome.saved, title);
          }
        });
      } else if (outcome.kind === 'native-shared') {
        toast.success(`Ready to save or share ${fileName}`);
      }
      return true;
    }

    if (window.AndroidImage && typeof window.AndroidImage.saveBase64Image === 'function') {
      const reader = new FileReader();
      reader.onload = () => {
        const s = String(reader.result || '');
        const idx = s.indexOf(',');
        const b64 = idx >= 0 ? s.slice(idx + 1) : s;
        window.AndroidImage?.saveBase64Image?.(b64, fileName);
      };
      reader.readAsDataURL(blob);
      toast.success('Saved image to device');
      return true;
    }

    await triggerBlobDownload(blob, fileName);
    toast.success(`Saved ${fileName}`);
    return true;
  }, [toast]);

  const shareCanvasPng = useCallback(async (options: {
    canvas: HTMLCanvasElement;
    fileName: string;
    title: string;
    fallbackText?: string;
  }): Promise<boolean> => {
    const blob = await new Promise<Blob | null>(res => options.canvas.toBlob(res, 'image/png'));
    if (!blob) return false;

    // 0. Native Capacitor Android/iOS Share Sheet
    if (Capacitor.isNativePlatform()) {
      const outcome = await saveOrShareBlob(blob, options.fileName, {
        title: options.title,
        text: options.fallbackText,
        dialogTitle: options.title
      });
      return outcome !== 'cancelled';
    }

    // 1. Legacy Android APK WebView Bridge
    if (window.AndroidShare && typeof window.AndroidShare.shareBase64Image === 'function') {
      const reader = new FileReader();
      reader.onload = () => {
        const s = String(reader.result || '');
        const idx = s.indexOf(',');
        const b64 = idx >= 0 ? s.slice(idx + 1) : s;
        window.AndroidShare?.shareBase64Image?.(b64, options.fileName, options.title);
      };
      reader.readAsDataURL(blob);
      return true;
    }

    // 2. Web Share API (files)
    const file = new File([blob], options.fileName, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: options.title });
        return true;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return false;
      }
    }

    // 3. Portaled Share Fallback Popup (WhatsApp / Copy / Save PNG)
    openShareFallback({
      title: options.title,
      subtitle: 'Your browser blocked direct image sharing. Save the PNG or share a summary below.',
      text: options.fallbackText || options.title,
      fileBlob: blob,
      fileName: options.fileName,
    });
    return true;
  }, [openShareFallback]);

  const shareTextFile = useCallback(async (options: {
    title: string;
    subtitle?: string;
    text: string;
    fileName: string;
    mimeType?: string;
    whatsappText?: string;
  }): Promise<void> => {
    const mime = options.mimeType || 'text/plain';
    const blob = new Blob([options.text], { type: mime });

    if (Capacitor.isNativePlatform()) {
      await saveOrShareBlob(blob, options.fileName, {
        title: options.title,
        text: options.subtitle || options.title,
        dialogTitle: options.title
      });
      return;
    }

    const file = new File([blob], options.fileName, { type: mime });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: options.title,
          text: options.subtitle || options.title,
        });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
      }
    } else if (navigator.share) {
      try {
        await navigator.share({
          title: options.title,
          text: options.whatsappText || options.text,
        });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
      }
    }

    openShareFallback({
      title: options.title,
      subtitle: options.subtitle || 'Direct sharing is unavailable in this browser. Choose an option below.',
      text: options.whatsappText || options.text,
      fileBlob: blob,
      fileName: options.fileName,
    });
  }, [openShareFallback]);

  const handleCopy = async () => {
    if (!payload?.text) return;
    const ok = await copyToClipboard(payload.text);
    if (ok) {
      setCopied(true);
      toast.success('Copied to clipboard');
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      toast.error('Could not copy to clipboard');
    }
  };

  const handleSave = () => {
    if (!payload?.fileBlob || !payload.fileName) return;
    if (
      payload.fileBlob.type === 'image/png' &&
      window.AndroidImage &&
      typeof window.AndroidImage.saveBase64Image === 'function'
    ) {
      const reader = new FileReader();
      reader.onload = () => {
        const s = String(reader.result || '');
        const idx = s.indexOf(',');
        const b64 = idx >= 0 ? s.slice(idx + 1) : s;
        window.AndroidImage?.saveBase64Image?.(b64, payload.fileName!);
      };
      reader.readAsDataURL(payload.fileBlob);
    } else {
      triggerBlobDownload(payload.fileBlob, payload.fileName);
    }
    toast.success(`Saved ${payload.fileName}`);
    closeModal();
  };

  const whatsappHref = payload?.text
    ? `https://wa.me/?text=${encodeURIComponent(payload.text.slice(0, 3800))}`
    : '';

  return (
    <ShareContext.Provider value={{ openShareFallback, shareTextFile, saveCanvasPng, shareCanvasPng }}>
      {children}
      {typeof document !== 'undefined' && payload &&
        createPortal(
          <div
            className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
            onClick={closeModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={payload.title}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-full sm:max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-[#1A1C19] border-t sm:border border-[#E2DFD7] dark:border-[#2D302A] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden pb-safe"
            >
              <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-[#E2DFD7] dark:border-[#2D302A]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Share2 className="w-4 h-4 text-[#1B4D3E] dark:text-[#4E9670] shrink-0" />
                    <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
                      {payload.title}
                    </h3>
                  </div>
                  {payload.subtitle && (
                    <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-1 leading-relaxed">
                      {payload.subtitle}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close share options"
                  className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-xl text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] transition-colors shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-2.5">
                {payload.text && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={closeModal}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>Share via WhatsApp</span>
                  </a>
                )}

                {payload.text && (
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#EFECE5] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors"
                  >
                    {copied ? <Check className="w-4 h-4 text-[#1B4D3E] dark:text-[#4E9670]" /> : <Copy className="w-4 h-4" />}
                    <span>{copied ? 'Copied to clipboard' : 'Copy text'}</span>
                  </button>
                )}

                {payload.fileBlob && payload.fileName && (
                  <button
                    type="button"
                    onClick={handleSave}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-white dark:bg-[#1A1C19] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span className="truncate">Save {payload.fileName}</span>
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </ShareContext.Provider>
  );
};

export const useShare = (): ShareContextType => {
  const ctx = useContext(ShareContext);
  if (!ctx) {
    throw new Error('useShare must be used within ShareProvider');
  }
  return ctx;
};
