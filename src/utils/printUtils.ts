import { Capacitor } from '@capacitor/core';
import { Printer } from '@capgo/capacitor-printer';
import { PRINT_SIZES } from '../types/timetable';
import {
  ANDROID_EXPORT_FOLDER,
  TimetablePrintNative,
  isAndroidDownloadsAvailable,
  type SavedDownloadResult
} from './nativeFiles';

declare global {
  interface Window {
    AndroidPrint?: {
      printPage?: () => void;
    };
  }
}

export interface TriggerPrintOptions {
  printSize?: 'xs' | 's' | 'm' | 'l' | 'xl';
  orientation?: 'landscape' | 'portrait';
  margin?: string;
  pageSize?: string;
  /** Descriptive name for the saved PDF / print job (browsers and the Android print job use this title). */
  title?: string;
  /** Optional explicit A4 page count for direct PDF export (prevents trailing blank pages). */
  pageCount?: number;
}

export function canSaveNativePdf(): boolean {
  return isAndroidDownloadsAvailable();
}

let activeCleanup: (() => void) | null = null;

function escHtmlTitle(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Deduplicate any repeated data:image/... base64 <img> tags (such as a school logo
 * repeated across multi-page timetables) into shared CSS rules so Android's
 * WebView IPC bridge never gets overwhelmed or crashes on multi-page prints.
 */
export function deduplicateDataImages(html: string): { html: string; css: string } {
  const imgTagRe = /<img\b([^>]*?)\bsrc=(["'])(data:image\/[^"']+)\2([^>]*?)\/?>/gi;
  const counts = new Map<string, number>();

  let m: RegExpExecArray | null;
  while ((m = imgTagRe.exec(html)) !== null) {
    const uri = m[3];
    counts.set(uri, (counts.get(uri) || 0) + 1);
  }

  const repeated = new Map<string, string>();
  const cssRules: string[] = [];
  let idx = 0;

  counts.forEach((count, uri) => {
    if (count > 1) {
      const cls = `ut-dedup-img-${idx++}`;
      repeated.set(uri, cls);
      const safeUri = uri.replace(/["\\\n\r]/g, '');
      cssRules.push(
        `.${cls} { display: inline-block; background-image: url("${safeUri}"); background-size: contain; background-repeat: no-repeat; background-position: left center; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }`,
        `.doc .logo.${cls} { background-position: center; }`
      );
    }
  });

  if (repeated.size === 0) {
    return { html, css: '' };
  }

  imgTagRe.lastIndex = 0;
  const replacedHtml = html.replace(imgTagRe, (full, before: string, _quote: string, uri: string, after: string) => {
    const dedupCls = repeated.get(uri);
    if (!dedupCls) return full;

    const attrs = `${before} ${after}`;
    const classMatch = attrs.match(/\bclass=(["'])([^"']*)\1/i);
    const styleMatch = attrs.match(/\bstyle=(["'])([^"']*)\1/i);

    const existingClasses = classMatch ? classMatch[2].trim() : '';
    const mergedClass = existingClasses ? `${existingClasses} ${dedupCls}` : dedupCls;

    let styleStr = styleMatch ? styleMatch[2].trim() : '';
    const hasExplicitWidth = /(?:^|;)\s*width\s*:/i.test(styleStr);
    const hasExplicitHeight = /(?:^|;)\s*height\s*:/i.test(styleStr);
    const hasLogoClass = /\blogo\b/.test(existingClasses);

    if (!hasLogoClass) {
      const maxW = styleStr.match(/max-width\s*:\s*([^;]+)/i)?.[1]?.trim();
      const maxH = styleStr.match(/max-height\s*:\s*([^;]+)/i)?.[1]?.trim();
      const extra: string[] = [];
      if (!hasExplicitWidth) extra.push(`width:${maxW || '120px'}`);
      if (!hasExplicitHeight) extra.push(`height:${maxH || '78px'}`);
      if (extra.length) {
        styleStr = styleStr ? `${styleStr.replace(/;$/, '')};${extra.join(';')};` : `${extra.join(';')};`;
      }
    }

    const styleAttr = styleStr ? ` style="${styleStr.replace(/"/g, '&quot;')}"` : '';
    return `<span role="img" aria-label="" class="${mergedClass}"${styleAttr}></span>`;
  });

  return { html: replacedHtml, css: cssRules.join('\n') };
}

/**
 * Build a complete standalone HTML5 print document with @page rules,
 * all active print CSS inlined, exact color-adjust flags, and deduplicated
 * base64 images for native Android printing.
 */
export function buildStandalonePrintDocument(
  htmlContent: string,
  options: TriggerPrintOptions = {}
): string {
  const sizeKey = options.printSize;
  const mult = sizeKey ? (PRINT_SIZES[sizeKey] || PRINT_SIZES.m).mult : 1;
  const portrait = options.orientation === 'portrait';
  const pageH = portrait ? '281mm' : '194mm';
  const marginStr = options.margin !== undefined ? options.margin : '8mm';
  const pageSize = options.pageSize || 'A4';
  const docTitle = (options.title || 'TimetableGrid').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'TimetableGrid';

  const { html: bodyHtml, css: dedupCss } = deduplicateDataImages(htmlContent);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escHtmlTitle(docTitle)}</title>
  <style>
    @page {
      size: ${pageSize} ${portrait ? 'portrait' : 'landscape'};
      margin: ${marginStr};
    }
    :root {
      --page-h: ${pageH};
      ${sizeKey ? `--mult: ${mult};` : ''}
    }
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: auto;
      background: #fff !important;
      color: #000 !important;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      overflow: visible !important;
    }
    #printArea {
      display: block !important;
      width: 100% !important;
      background: #fff !important;
      color: #000 !important;
      --page-h: ${pageH};
      ${sizeKey ? `--mult: ${mult};` : ''}
    }
    .print-studio-page,
    .print-studio-page table {
      line-height: 1.2;
    }
    .print-sheet {
      background: #fff !important;
      color: #000 !important;
    }
    .print-sheet th,
    .print-sheet td {
      border-top: none !important;
      border-left: none !important;
      border-right: none !important;
      border-bottom: 0.5pt solid #000 !important;
      padding: calc(1.8mm * var(--mult, 1)) calc(1.5mm * var(--mult, 1)) !important;
      font-weight: 700 !important;
      text-align: center !important;
      vertical-align: middle !important;
      word-break: break-word !important;
      overflow-wrap: break-word !important;
      white-space: normal !important;
      line-height: 1.2 !important;
      color: #000 !important;
      background: #fff !important;
    }
    .print-sheet th {
      border-top: 1.75pt solid #000 !important;
      border-bottom: 1pt solid #000 !important;
      border-left: none !important;
      border-right: none !important;
      background: #fff !important;
      font-size: calc(9pt * var(--mult, 1)) !important;
      text-transform: uppercase !important;
      letter-spacing: 0.06em !important;
    }
    .print-sheet tbody th,
    .print-sheet tbody td:first-child {
      font-family: Georgia, 'Times New Roman', serif !important;
      font-weight: 700 !important;
      text-align: left !important;
      border-bottom: 0.5pt solid #000 !important;
    }
    .print-sheet td {
      font-size: calc(8.5pt * var(--mult, 1)) !important;
    }
    ${dedupCss}
  </style>
</head>
<body>
  <div id="printArea">${bodyHtml}</div>
</body>
</html>`;
}

/**
 * Build a pixel-aligned A4 HTML document specifically for direct Android PdfDocument rendering:
 * locks viewport width to exact A4 CSS pixels (1123x794 landscape or 794x1123 portrait) and
 * aligns every .print-studio-page cleanly to page boundaries so multi-page PDFs never slice rows.
 */
export function buildPdfRenderDocument(
  htmlContent: string,
  options: TriggerPrintOptions = {}
): string {
  const sizeKey = options.printSize;
  const mult = sizeKey ? (PRINT_SIZES[sizeKey] || PRINT_SIZES.m).mult : 1;
  const portrait = options.orientation === 'portrait';
  const pageWidthPx = portrait ? 794 : 1123;
  const pageHeightPx = portrait ? 1123 : 794;
  const pageH = portrait ? '281mm' : '194mm';
  const marginStr = options.margin !== undefined ? options.margin : '8mm';
  const docTitle = (options.title || 'TimetableGrid').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'TimetableGrid';
  const hasStudioPages = htmlContent.includes('print-studio-page');

  const { html: bodyHtml, css: dedupCss } = deduplicateDataImages(htmlContent);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${pageWidthPx}, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>${escHtmlTitle(docTitle)}</title>
  <style>
    :root {
      --page-h: ${pageH};
      ${sizeKey ? `--mult: ${mult};` : ''}
    }
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: ${pageWidthPx}px;
      background: #fff !important;
      color: #000 !important;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      overflow-x: hidden;
    }
    #printArea {
      display: block !important;
      width: ${pageWidthPx}px !important;
      padding: ${hasStudioPages ? '0' : marginStr};
      background: #fff !important;
      color: #000 !important;
      --page-h: ${pageH};
      ${sizeKey ? `--mult: ${mult};` : ''}
    }
    .print-studio-page {
      width: ${pageWidthPx}px !important;
      height: ${pageHeightPx}px !important;
      min-height: ${pageHeightPx}px !important;
      max-height: ${pageHeightPx}px !important;
      padding: ${marginStr} !important;
      margin: 0 !important;
      overflow: hidden !important;
      background: #fff !important;
      color: #000 !important;
      line-height: 1.2;
      box-sizing: border-box !important;
    }
    .print-studio-page table {
      line-height: 1.2;
    }
    .print-sheet {
      background: #fff !important;
      color: #000 !important;
    }
    .print-sheet th,
    .print-sheet td {
      border-top: none !important;
      border-left: none !important;
      border-right: none !important;
      border-bottom: 0.5pt solid #000 !important;
      padding: calc(1.8mm * var(--mult, 1)) calc(1.5mm * var(--mult, 1)) !important;
      font-weight: 700 !important;
      text-align: center !important;
      vertical-align: middle !important;
      word-break: break-word !important;
      overflow-wrap: break-word !important;
      white-space: normal !important;
      line-height: 1.2 !important;
      color: #000 !important;
      background: #fff !important;
    }
    .print-sheet th {
      border-top: 1.75pt solid #000 !important;
      border-bottom: 1pt solid #000 !important;
      border-left: none !important;
      border-right: none !important;
      background: #fff !important;
      font-size: calc(9pt * var(--mult, 1)) !important;
      text-transform: uppercase !important;
      letter-spacing: 0.06em !important;
    }
    .print-sheet tbody th,
    .print-sheet tbody td:first-child {
      font-family: Georgia, 'Times New Roman', serif !important;
      font-weight: 700 !important;
      text-align: left !important;
      border-bottom: 0.5pt solid #000 !important;
    }
    .print-sheet td {
      font-size: calc(8.5pt * var(--mult, 1)) !important;
    }
    ${dedupCss}
  </style>
</head>
<body>
  <div id="printArea">${bodyHtml}</div>
</body>
</html>`;
}

/**
 * Directly renders a vector A4 PDF on Android and saves it into Downloads/TimetableGrid/.
 */
export async function saveAsPdf(
  htmlContent: string,
  options: TriggerPrintOptions = {}
): Promise<SavedDownloadResult> {
  if (!canSaveNativePdf()) {
    throw new Error('Direct PDF saving is only available in the Android app.');
  }

  const cleanTitle = (options.title || 'TimetableGrid')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim() || 'TimetableGrid';
  const orientation: 'landscape' | 'portrait' =
    options.orientation === 'portrait' ? 'portrait' : 'landscape';

  const pdfHtml = buildPdfRenderDocument(htmlContent, {
    ...options,
    orientation,
    pageSize: options.pageSize || 'A4',
    title: cleanTitle
  });

  return TimetablePrintNative.saveHtmlAsPdf({
    name: cleanTitle,
    html: pdfHtml,
    orientation,
    pageCount: options.pageCount,
    folder: ANDROID_EXPORT_FOLDER
  });
}

/**
 * Unified print entry point used by every print button across the app:
 * - On native Android (Capacitor): prints a standalone HTML document via TimetablePrint (A4 + orientation + Color).
 * - On web browsers: uses the existing offscreen #printArea + window.print() flow untouched.
 */
export function triggerPrint(
  htmlContent: string,
  options: TriggerPrintOptions = {}
) {
  const cleanTitle = (options.title || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();

  // 1. Native Android / iOS via Capacitor
  if (Capacitor.isNativePlatform()) {
    const jobName = cleanTitle || 'TimetableGrid';
    const orientation: 'landscape' | 'portrait' =
      options.orientation === 'portrait' ? 'portrait' : 'landscape';
    const fullStandaloneHtml = buildStandalonePrintDocument(htmlContent, {
      ...options,
      orientation,
      pageSize: options.pageSize || 'A4',
      title: jobName
    });

    const fallbackPrint = () =>
      Printer.printHtml({
        name: jobName,
        html: fullStandaloneHtml
      }).catch(err => {
        console.error('Native Capacitor print failed:', err);
      });

    if (Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('TimetablePrint')) {
      void TimetablePrintNative.printHtml({
        name: jobName,
        html: fullStandaloneHtml,
        orientation,
        paperSize: 'A4',
        colorMode: 'color'
      }).catch(err => {
        console.warn('TimetablePrint plugin failed, falling back to Capacitor Printer:', err);
        return fallbackPrint();
      });
    } else {
      void fallbackPrint();
    }
    return;
  }

  // 2. Web browser (keep existing offscreen #printArea + window.print() behavior untouched)
  const printArea = document.getElementById('printArea');
  if (!printArea) return;

  if (activeCleanup) {
    activeCleanup();
  }

  const sizeKey = options.printSize;
  const mult = sizeKey ? (PRINT_SIZES[sizeKey] || PRINT_SIZES.m).mult : 1;
  const portrait = options.orientation === 'portrait';
  const pageH = portrait ? '281mm' : '194mm';
  const marginStr = options.margin !== undefined ? options.margin : '8mm';
  const pageSize = options.pageSize || 'A4';

  const styleId = 'dynamicPrintPage';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `
    @media print {
      @page { size: ${pageSize} ${portrait ? 'portrait' : 'landscape'}; margin: ${marginStr}; }
      html, body { background: #fff !important; color: #000 !important; }
      #root > div > :not(#printArea) { display: none !important; }
      #root > div { min-height: 0 !important; display: block !important; }
      #printArea {
        display: block !important;
        position: static !important;
        left: auto !important;
        top: auto !important;
        width: 100% !important;
        height: auto !important;
        overflow: visible !important;
        opacity: 1 !important;
        pointer-events: auto !important;
        z-index: auto !important;
        background: #fff !important;
        --page-h: ${pageH};
      }
    }
  `;

  if (sizeKey) {
    printArea.style.setProperty('--mult', String(mult));
  } else {
    printArea.style.removeProperty('--mult');
  }
  printArea.innerHTML = htmlContent;
  printArea.style.display = 'block';

  const originalTitle = document.title;
  if (cleanTitle) document.title = cleanTitle;

  const cleanup = () => {
    if (cleanTitle) document.title = originalTitle;
    printArea.innerHTML = '';
    printArea.style.display = 'none';
    window.removeEventListener('afterprint', cleanup);
    clearTimeout(fallbackTimer);
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }
  };
  activeCleanup = cleanup;

  const isLegacyAndroidBridge = !!(window.AndroidPrint && typeof window.AndroidPrint.printPage === 'function');
  const fallbackMs = isLegacyAndroidBridge ? 60000 : 5000;
  const fallbackTimer = window.setTimeout(cleanup, fallbackMs);
  window.addEventListener('afterprint', cleanup);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        if (isLegacyAndroidBridge) {
          window.AndroidPrint!.printPage!();
        } else {
          window.print();
        }
      } catch (err) {
        console.error('Print error:', err);
      }
    });
  });
}