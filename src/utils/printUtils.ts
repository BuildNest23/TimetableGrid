import { PRINT_SIZES } from '../types/timetable';

declare global {
  interface Window {
    AndroidPrint?: {
      printPage?: () => void;
    };
  }
}

let activeCleanup: (() => void) | null = null;

export function triggerPrint(
  htmlContent: string,
  options: {
    printSize?: 'xs' | 's' | 'm' | 'l' | 'xl';
    orientation?: 'landscape' | 'portrait';
    margin?: string;
    pageSize?: string;
    /** Descriptive name for the saved PDF / print job (browsers and the Android print job use the page title as the file name). */
    title?: string;
  } = {}
) {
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

  // Configure @page orientation, size, margin + height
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

  // Name the saved file after what is being printed, then restore the app title afterwards.
  const originalTitle = document.title;
  const cleanTitle = (options.title || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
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

  // Android bridge has no afterprint → long fallback
  const isAndroid = !!(window.AndroidPrint && typeof window.AndroidPrint.printPage === 'function');
  const fallbackMs = isAndroid ? 60000 : 5000;
  const fallbackTimer = window.setTimeout(cleanup, fallbackMs);
  window.addEventListener('afterprint', cleanup);

  // Give the browser 2 frames to lay out offscreen, then print
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        if (isAndroid) {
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