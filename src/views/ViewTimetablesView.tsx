import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useBackClose } from '../hooks/useBackClose';
import { useTimetable } from '../context/TimetableContext';
import { useToast } from '../context/ToastContext';
import { useShare } from '../context/ShareContext';
import { usePersistentState } from '../hooks/usePersistentState';
import {
  buildClassCardHTML,
  buildTeacherCardHTML,
  buildPeriodCardHTML,
  buildCardDocumentHTML,
  getFreeTeachersForPeriod
} from '../utils/printEngine';
import { createTimetableCanvas } from '../utils/canvasExport';
import { getPeriodTimes, PeriodTimeInfo } from '../utils/timings';
import { canSaveNativePdf, saveAsPdf, triggerPrint } from '../utils/printUtils';
import { shareSavedDownload } from '../utils/nativeFiles';
import { useNow } from '../hooks/useNow';
import { getLiveScheduleStatus } from '../utils/liveSchedule';
import {
  Search,
  X,
  Clock,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Printer,
  FileDown,
  Image as ImageIcon,
  Share2,
  Loader2,
  AlertCircle,
  Info
} from 'lucide-react';

interface PopupItem {
  type: 'class' | 'teacher' | 'period';
  id: string | number;
}

export const ViewTimetablesView: React.FC = () => {
  const {
    data,
    teacherPeriodSummary,
    getLeavesForDate,
    getTeacherTotalPeriods
  } = useTimetable();
  const toast = useToast();
  const { saveCanvasPng, shareCanvasPng } = useShare();

  const [search, setSearch] = useState<string>('');
  const [showFridayOnCards, setShowFridayOnCards] = usePersistentState<boolean>('utShowFridayOnCards', true);
  const [popupItem, setPopupItem] = useState<PopupItem | null>(null);
  const [history, setHistory] = useState<PopupItem[]>([]);

  // Live real-time clock to highlight running period
  const now = useNow(10000);
  const liveStatus = useMemo(() => getLiveScheduleStatus(data, now), [data, now]);

  // Shared timings result
  const timings = useMemo(() => getPeriodTimes(data), [data]);

  const showStripToggle = useMemo(() => {
    return timings.fridayEnabled && (timings.hasDifferingPeriods || timings.hasAnyDifference);
  }, [timings]);

  const [stripTimingMode, setStripTimingMode] = useState<'normal' | 'friday'>(() => {
    const ft = data.fridayTimings;
    if (ft && ft.enabled) {
      const jsDay = new Date().getDay();
      const todayIndex = jsDay === 0 ? 6 : jsDay - 1;
      const targetDayIndex = typeof ft.dayIndex === 'number' ? ft.dayIndex : 4;
      if (todayIndex === targetDayIndex) {
        return 'friday';
      }
    }
    return 'normal';
  });

  // Action loading states
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [isSavingPdf, setIsSavingPdf] = useState<boolean>(false);
  const [isSavingImage, setIsSavingImage] = useState<boolean>(false);
  const [isSharing, setIsSharing] = useState<boolean>(false);
  const showSavePdf = canSaveNativePdf();

  // Preview sizing
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState<number>(0.5);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // Focus management
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedElementRef = useRef<HTMLElement | null>(null);

  // Filtered classes
  const query = search.trim().toLowerCase();

  const filteredClasses = useMemo(() => {
    if (!query) return data.classes;
    return data.classes.filter(c => {
      const name = (c[0] || '').toLowerCase();
      const incharge = (c[1] || '').toLowerCase();
      const section = (c[2] || '').toLowerCase();
      return name.includes(query) || incharge.includes(query) || section.includes(query);
    });
  }, [data.classes, query]);

  // Base teachers respecting hideEmptyTeachersInTT
  const baseTeachers = useMemo(() => {
    if (!data.hideEmptyTeachersInTT) return data.teachers;
    return data.teachers.filter(t =>
      data.periods.some((_, pi) => teacherPeriodSummary(t, pi) !== 'Free')
    );
  }, [data.teachers, data.periods, data.hideEmptyTeachersInTT, teacherPeriodSummary]);

  // Filtered teachers
  const filteredTeachers = useMemo(() => {
    if (!query) return baseTeachers;
    return baseTeachers.filter(t => {
      const name = t.toLowerCase();
      const info = data.teacherInfo[t] || { qual: '', rank: '', desig: '' };
      return (
        name.includes(query) ||
        (info.qual || '').toLowerCase().includes(query) ||
        (info.rank || '').toLowerCase().includes(query) ||
        (info.desig || '').toLowerCase().includes(query)
      );
    });
  }, [baseTeachers, query, data.teacherInfo]);

  // Class sections grouping
  const sectionsGrouped = useMemo(() => {
    const rawSections = Array.from(new Set(data.classes.map(c => (c[2] || '').trim())));
    const named = rawSections.filter(s => s.length > 0);
    const hasUnsectioned = rawSections.some(s => s.length === 0);

    const result: Array<{ name: string; isOther: boolean; classes: typeof data.classes }> = [];

    named.forEach(secName => {
      const secClasses = filteredClasses.filter(c => (c[2] || '').trim() === secName);
      if (secClasses.length > 0) {
        result.push({ name: secName, isOther: false, classes: secClasses });
      }
    });

    if (hasUnsectioned) {
      const unsecClasses = filteredClasses.filter(c => !(c[2] || '').trim());
      if (unsecClasses.length > 0) {
        result.push({ name: 'OTHER CLASSES', isOther: true, classes: unsecClasses });
      }
    }

    return result;
  }, [data.classes, filteredClasses]);

  // Break and Period groupings for School Timings strip grid
  const timingsLayout = useMemo(() => {
    const isFriday = stripTimingMode === 'friday';
    const breakInfo = isFriday ? timings.fridayBreak : timings.normalBreak;
    const breakAfter = breakInfo.breakAfter;

    const bIdx = data.periods.indexOf(breakAfter);
    const hasBreak = breakAfter > 0 && bIdx >= 0 && bIdx < data.periods.length - 1;

    let group1: PeriodTimeInfo[] = [];
    let group2: PeriodTimeInfo[] = [];

    if (hasBreak) {
      group1 = timings.periods.slice(0, bIdx + 1);
      group2 = timings.periods.slice(bIdx + 1);
    } else {
      group1 = timings.periods;
      group2 = [];
    }

    const breakText = breakInfo.time
      ? `${breakInfo.label.toUpperCase()} · ${breakInfo.time}`
      : breakInfo.label.toUpperCase();

    return { hasBreak, breakText, group1, group2 };
  }, [data.periods, stripTimingMode, timings]);

  const openClassPopup = (className: string) => {
    lastFocusedElementRef.current = document.activeElement as HTMLElement | null;
    setHistory([]);
    setPopupItem({ type: 'class', id: className });
  };

  const openTeacherPopup = (teacherName: string) => {
    lastFocusedElementRef.current = document.activeElement as HTMLElement | null;
    setHistory([]);
    setPopupItem({ type: 'teacher', id: teacherName });
  };

  const openPeriodPopup = (periodNum: number) => {
    lastFocusedElementRef.current = document.activeElement as HTMLElement | null;
    setHistory([]);
    setPopupItem({ type: 'period', id: periodNum });
  };

  const closePopup = useCallback(() => {
    setPopupItem(null);
    setHistory([]);
  }, []);
  useBackClose(!!popupItem, closePopup);

  const navigateToTeacher = (t: string) => {
    if (popupItem) setHistory(prev => [...prev, popupItem]);
    setPopupItem({ type: 'teacher', id: t });
  };

  const navigateToClass = (cName: string) => {
    if (popupItem) setHistory(prev => [...prev, popupItem]);
    setPopupItem({ type: 'class', id: cName });
  };

  const handleBack = () => {
    if (history.length === 0) return;
    const nextHistory = [...history];
    const prevItem = nextHistory.pop()!;
    setHistory(nextHistory);
    setPopupItem(prevItem);
  };

  const { currentIndex, prevItem, nextItem } = useMemo(() => {
    if (!popupItem) return { currentIndex: -1, prevItem: null, nextItem: null };

    if (popupItem.type === 'class') {
      const idx = filteredClasses.findIndex(c => c[0] === popupItem.id);
      if (idx === -1) return { currentIndex: -1, prevItem: null, nextItem: null };
      const prev = idx > 0 ? filteredClasses[idx - 1][0] : filteredClasses[filteredClasses.length - 1][0];
      const next = idx < filteredClasses.length - 1 ? filteredClasses[idx + 1][0] : filteredClasses[0][0];
      return {
        currentIndex: idx,
        prevItem: { type: 'class' as const, id: prev },
        nextItem: { type: 'class' as const, id: next }
      };
    }

    if (popupItem.type === 'teacher') {
      const idx = filteredTeachers.findIndex(t => t === popupItem.id);
      if (idx === -1) return { currentIndex: -1, prevItem: null, nextItem: null };
      const prev = idx > 0 ? filteredTeachers[idx - 1] : filteredTeachers[filteredTeachers.length - 1];
      const next = idx < filteredTeachers.length - 1 ? filteredTeachers[idx + 1] : filteredTeachers[0];
      return {
        currentIndex: idx,
        prevItem: { type: 'teacher' as const, id: prev },
        nextItem: { type: 'teacher' as const, id: next }
      };
    }

    const pNum = typeof popupItem.id === 'number' ? popupItem.id : Number(popupItem.id);
    const idx = data.periods.indexOf(pNum);
    if (idx === -1) return { currentIndex: -1, prevItem: null, nextItem: null };
    const prev = idx > 0 ? data.periods[idx - 1] : data.periods[data.periods.length - 1];
    const next = idx < data.periods.length - 1 ? data.periods[idx + 1] : data.periods[0];
    return {
      currentIndex: idx,
      prevItem: { type: 'period' as const, id: prev },
      nextItem: { type: 'period' as const, id: next }
    };
  }, [popupItem, filteredClasses, filteredTeachers, data.periods]);

  // Keyboard navigation
  useEffect(() => {
    if (!popupItem) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePopup();
      } else if (e.key === 'ArrowLeft' && prevItem) {
        e.preventDefault();
        setPopupItem(prevItem);
      } else if (e.key === 'ArrowRight' && nextItem) {
        e.preventDefault();
        setPopupItem(nextItem);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [popupItem, prevItem, nextItem, closePopup]);

  // Focus lock and restoration
  useEffect(() => {
    if (popupItem) {
      closeButtonRef.current?.focus();
    } else if (lastFocusedElementRef.current) {
      lastFocusedElementRef.current.focus();
    }
  }, [popupItem]);

  // Compute preview scale to fit container while maintaining A4 portrait aspect ratio (794 x 1123)
  useEffect(() => {
    if (!popupItem) return;
    const container = previewContainerRef.current;
    if (!container) return;

    const updateScale = () => {
      const containerWidth = container.clientWidth || 320;
      const containerHeight = container.clientHeight || 450;
      const scaleX = (containerWidth - 16) / 794;
      const scaleY = (containerHeight - 16) / 1123;
      const scale = Math.max(0.2, Math.min(scaleX, scaleY, 0.75));
      setPreviewScale(scale);
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(container);
    return () => observer.disconnect();
  }, [popupItem]);

  // Data used for popup cards: when unchecked, Friday times are omitted
  const cardData = useMemo(() => {
    if (showFridayOnCards || !data.fridayTimings) return data;
    return {
      ...data,
      fridayTimings: {
        ...data.fridayTimings,
        periodTimes: Array.isArray(data.fridayTimings.periodTimes)
          ? data.fridayTimings.periodTimes.map(() => ({ start: '', end: '' }))
          : [],
        assemblyTime: { start: '', end: '' }
      }
    };
  }, [data, showFridayOnCards]);

  const cardHtml = useMemo(() => {
    if (!popupItem) return '';
    if (popupItem.type === 'class') {
      return buildClassCardHTML(cardData, String(popupItem.id));
    }
    if (popupItem.type === 'teacher') {
      return buildTeacherCardHTML(cardData, String(popupItem.id), teacherPeriodSummary);
    }
    const periodNum = typeof popupItem.id === 'number' ? popupItem.id : Number(popupItem.id);
    return buildPeriodCardHTML(cardData, periodNum, {
      getLeavesForDate,
      getTeacherTotalPeriods
    });
  }, [popupItem, cardData, teacherPeriodSummary, getLeavesForDate, getTeacherTotalPeriods]);

  const iframeDocHtml = useMemo(() => {
    if (!cardHtml) return '';
    return buildCardDocumentHTML(cardHtml);
  }, [cardHtml]);

  const teacherFreePeriods = useMemo(() => {
    if (!popupItem || popupItem.type !== 'teacher') return 0;
    const t = String(popupItem.id);
    return data.periods.filter((_, pi) => teacherPeriodSummary(t, pi) === 'Free').length;
  }, [popupItem, data.periods, teacherPeriodSummary]);

  const relatedChips = useMemo(() => {
    if (!popupItem) return [];

    if (popupItem.type === 'class') {
      const targetClass = data.classes.find(c => c[0] === popupItem.id);
      if (!targetClass) return [];
      const teachers = new Set<string>();
      (targetClass[4] || []).forEach(t => {
        if (t && t !== '—' && t !== 'Free') teachers.add(t);
      });
      if (targetClass[5]) {
        targetClass[5].forEach(s2 => {
          if (s2?.teacher && s2.teacher !== '—' && s2.teacher !== 'Free') {
            teachers.add(s2.teacher);
          }
        });
      }
      return Array.from(teachers).map(t => ({ label: t, type: 'teacher' as const, id: t }));
    }

    if (popupItem.type === 'teacher') {
      const t = String(popupItem.id);
      const classes = new Set<string>();
      data.classes.forEach(c => {
        const incharge = c[1];
        if (incharge === t) classes.add(c[0]);
        (c[4] || []).forEach(teach => {
          if (teach === t) classes.add(c[0]);
        });
        if (c[5]) {
          c[5].forEach(s2 => {
            if (s2?.teacher === t) classes.add(c[0]);
          });
        }
      });
      return Array.from(classes).map(cName => ({ label: cName, type: 'class' as const, id: cName }));
    }

    const periodNum = typeof popupItem.id === 'number' ? popupItem.id : Number(popupItem.id);
    const pIdx = Math.max(0, data.periods.indexOf(periodNum));
    const freeStaff = getFreeTeachersForPeriod(data, pIdx, {
      getLeavesForDate,
      getTeacherTotalPeriods
    });
    return freeStaff.map(t => ({ label: t, type: 'teacher' as const, id: t }));
  }, [popupItem, data, getLeavesForDate, getTeacherTotalPeriods]);

  // Build plain-text fallback summary for ShareFallbackModal
  const buildFallbackSummary = (): string => {
    if (!popupItem) return '';
    const school = data.schoolName || 'School Timetable';
    if (popupItem.type === 'class') {
      const cls = data.classes.find(c => c[0] === popupItem.id);
      const lines = [`${school} — Class ${popupItem.id}`];
      if (cls?.[1]) lines.push(`Incharge: ${cls[1]}`);
      data.periods.forEach((p, pi) => {
        const sub = cls?.[3]?.[pi] || '—';
        const tea = cls?.[4]?.[pi] || '—';
        lines.push(`P${p}: ${sub}${tea && tea !== '—' ? ` (${tea})` : ''}`);
      });
      return lines.join('\n');
    }
    if (popupItem.type === 'teacher') {
      const t = String(popupItem.id);
      const lines = [`${school} — ${t}`];
      data.periods.forEach((p, pi) => {
        lines.push(`P${p}: ${teacherPeriodSummary(t, pi)}`);
      });
      return lines.join('\n');
    }
    const pNum = typeof popupItem.id === 'number' ? popupItem.id : Number(popupItem.id);
    const pIdx = Math.max(0, data.periods.indexOf(pNum));
    const lines = [`${school} — Period ${pNum}`];
    data.classes.forEach(c => {
      const sub = c[3]?.[pIdx] || '—';
      const tea = c[4]?.[pIdx] || '—';
      lines.push(`${c[0]}: ${sub}${tea && tea !== '—' ? ` (${tea})` : ''}`);
    });
    return lines.join('\n');
  };

  // Actions: Print, Save PDF, Save Image, Share
  const buildCardPrintPayload = () => {
    if (!popupItem || !cardHtml) return null;
    const sheet = `<div style="width:100%; height:var(--page-h, 281mm); max-height:var(--page-h, 281mm); overflow:hidden; display:flex; flex-direction:column;">${cardHtml}</div>`;
    const printTitle = popupItem.type === 'class'
      ? `Class ${popupItem.id} Timetable`
      : popupItem.type === 'teacher'
        ? `Teacher ${popupItem.id} Timetable`
        : `Period ${popupItem.id} Timetable`;
    const title = `${printTitle}${data.schoolName ? ' - ' + data.schoolName : ''}`;
    return { sheet, title };
  };

  const handlePrint = () => {
    const payload = buildCardPrintPayload();
    if (!payload) return;
    setIsPrinting(true);
    try {
      triggerPrint(payload.sheet, { orientation: 'portrait', title: payload.title });
    } catch (err) {
      console.error('Print error:', err);
      toast.error('Failed to start print.');
    } finally {
      window.setTimeout(() => setIsPrinting(false), 500);
    }
  };

  const handleSavePdf = async () => {
    const payload = buildCardPrintPayload();
    if (!payload || isSavingPdf) return;
    setIsSavingPdf(true);
    try {
      const saved = await saveAsPdf(payload.sheet, {
        orientation: 'portrait',
        margin: '8mm',
        pageCount: 1,
        title: payload.title
      });
      toast.success(`Saved to ${saved.displayPath}`, 5500, {
        label: 'Share',
        onClick: () => {
          void shareSavedDownload(saved, payload.title);
        }
      });
    } catch (err) {
      console.error('PDF export error:', err);
      toast.error('Failed to save PDF to Downloads/TimetableGrid.');
    } finally {
      setIsSavingPdf(false);
    }
  };

  const toXhtml = (html: string): string => {
    try {
      const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
      const ser = new XMLSerializer();
      return Array.from(doc.body.childNodes).map(n => ser.serializeToString(n)).join('');
    } catch {
      return html;
    }
  };

  const renderCardCanvas = (): Promise<HTMLCanvasElement | null> => {
    if (!cardHtml) return Promise.resolve(null);

    const width = 794;
    const height = 1123;
    const scale = 2;

    const svgXml =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<foreignObject width="100%" height="100%">` +
      `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px; height:${height}px; background:#fff; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">` +
      toXhtml(cardHtml) +
      `</div></foreignObject></svg>`;

    return new Promise((resolve) => {
      let settled = false;
      const finish = (c: HTMLCanvasElement | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(c);
      };
      const timer = setTimeout(() => finish(null), 10000);

      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = width * scale;
          canvas.height = height * scale;
          const ctx = canvas.getContext('2d');
          if (!ctx) return finish(null);
          ctx.scale(scale, scale);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0);
          finish(canvas);
        } catch (e) {
          console.error('Card rasterise error:', e);
          finish(null);
        }
      };
      img.onerror = () => finish(null);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgXml);
    });
  };

  const getExportCanvas = async (): Promise<HTMLCanvasElement | null> => {
    const fromCard = await renderCardCanvas();
    if (fromCard) {
      try { fromCard.toDataURL('image/png').length; return fromCard; } catch { /* fall through */ }
    }
    if (popupItem && (popupItem.type === 'class' || popupItem.type === 'teacher')) {
      try {
        return await createTimetableCanvas(popupItem.type, data, {
          selectedClass: popupItem.type === 'class' ? String(popupItem.id) : undefined,
          selectedTeacher: popupItem.type === 'teacher' ? String(popupItem.id) : undefined,
          teacherPeriodSummary,
          teacherTotalPeriods: getTeacherTotalPeriods,
          getLeavesForDate
        });
      } catch (e) {
        console.error('Fallback canvas error:', e);
      }
    }
    return null;
  };

  const getFileName = (): string => {
    if (!popupItem) return 'Timetable.png';
    if (popupItem.type === 'class') return `Timetable-Class-${popupItem.id}.png`;
    if (popupItem.type === 'teacher') return `Timetable-${popupItem.id}.png`;
    return `${data.schoolName || 'School'} - Period ${popupItem.id}.png`;
  };

  const handleSaveImage = async () => {
    if (!popupItem) return;
    setIsSavingImage(true);
    try {
      const canvas = await getExportCanvas();
      if (!canvas) throw new Error('Canvas generation failed');
      const ok = await saveCanvasPng(canvas, getFileName());
      if (!ok) toast.error('Failed to save image.');
    } catch (err) {
      console.error('Save image error:', err);
      toast.error('Failed to save image.');
    } finally {
      setIsSavingImage(false);
    }
  };

  const handleShare = async () => {
    if (!popupItem) return;
    setIsSharing(true);
    try {
      const canvas = await getExportCanvas();
      if (!canvas) throw new Error('Canvas generation failed');
      const fileName = getFileName();
      const title = fileName.replace('.png', '');
      const ok = await shareCanvasPng({
        canvas,
        fileName,
        title,
        fallbackText: buildFallbackSummary(),
      });
      if (!ok) {
        // User cancelled or couldn't generate blob
      }
    } catch (err: unknown) {
      if ((err as Error)?.name !== 'AbortError') {
        console.error('Share error:', err);
        toast.error('Failed to share.');
      }
    } finally {
      setIsSharing(false);
    }
  };

  // Render a period tile for the View page timings strip
  const renderPeriodTile = (item: PeriodTimeInfo) => {
    const timeDisplay = stripTimingMode === 'friday'
      ? (item.friday || item.normal || '—')
      : (item.normal || '—');

    const isRunningNow = liveStatus.type === 'period' && liveStatus.activePeriodIndex === item.periodIndex;

    return (
      <button
        key={item.period}
        type="button"
        onClick={() => openPeriodPopup(item.period)}
        aria-label={`Open Period ${item.period}${isRunningNow ? ' (Running now)' : ''}`}
        className={`w-full min-h-[60px] flex flex-col items-center justify-center px-3 py-3 rounded-xl text-center transition-colors cursor-pointer group ${
          isRunningNow
            ? 'bg-[#E6F0EC] dark:bg-[#192C23] border border-[#1B4D3E] dark:border-[#4E9670]'
            : 'bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#EFECE5] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A]'
        }`}
      >
        <div className="flex items-center gap-1.5 flex-wrap justify-center">
          <span className={`text-xs sm:text-sm font-bold tabular-nums transition-colors ${
            isRunningNow
              ? 'text-[#1B4D3E] dark:text-[#6BB68E]'
              : 'text-[#1C1D1A] dark:text-[#ECEBE6] group-hover:text-[#1B4D3E] dark:group-hover:text-[#6BB68E]'
          }`}>
            Period {item.period}
          </span>
          {isRunningNow && (
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#1B4D3E] dark:text-[#6BB68E] tabular-nums">
              · Live{liveStatus.remainingMinutes > 0 ? ` (${liveStatus.remainingMinutes}m)` : ''}
            </span>
          )}
        </div>
        <div className="mt-1 text-center">
          <span className={`text-xs font-mono tabular-nums break-words ${
            isRunningNow
              ? 'text-[#1B4D3E] dark:text-[#A3D9BB] font-semibold'
              : 'text-[#5C5B55] dark:text-[#A6A59D]'
          }`}>
            {timeDisplay}
          </span>
        </div>
      </button>
    );
  };

  // Render a group of period tiles in a 2-column grid (4 columns on wide screens), odd tile centered on 2-col
  const renderPeriodGrid = (items: PeriodTimeInfo[]) => {
    if (items.length === 0) return null;

    const rows: PeriodTimeInfo[][] = [];
    for (let i = 0; i < items.length; i += 2) {
      rows.push(items.slice(i, i + 2));
    }

    return (
      <div className="space-y-2.5">
        {rows.map((row, rIdx) => {
          if (row.length === 2) {
            return (
              <div key={rIdx} className="grid grid-cols-2 gap-2.5">
                {renderPeriodTile(row[0])}
                {renderPeriodTile(row[1])}
              </div>
            );
          }
          return (
            <div key={rIdx} className="grid grid-cols-2 gap-2.5">
              <div className="col-span-2 flex justify-center">
                <div className="w-[calc(50%-0.3125rem)]">
                  {renderPeriodTile(row[0])}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* ---------------- A) HEADER CARD ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] rounded-2xl p-4 sm:p-5 space-y-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1C1D1A] dark:text-[#ECEBE6]">
            {data.schoolName || 'School Timetable'}
          </h1>
          <p className="text-xs sm:text-sm text-[#5C5B55] dark:text-[#A6A59D] mt-1 tabular-nums">
            {data.academicYear || 'Academic Year'} · {data.classes.length} classes · {data.teachers.length} teachers · {data.periods.length} periods
          </p>
        </div>

        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7C7A72] dark:text-[#82817A] pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search class, section, or teacher..."
            className="w-full min-h-[44px] pl-10 pr-11 py-2.5 bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] dark:placeholder:text-[#82817A] focus:outline-none focus:border-[#1B4D3E] dark:focus:border-[#4E9670] transition-colors"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#7C7A72] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6] rounded-lg transition-colors"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </section>

      {/* ---------------- B) SCHOOL TIMINGS CARD ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
            <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              School Timings
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {showStripToggle && (
              <div className="inline-flex items-center p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl border border-[#E2DFD7] dark:border-[#2D302A]">
                <button
                  type="button"
                  onClick={() => setStripTimingMode('normal')}
                  className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    stripTimingMode === 'normal'
                      ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610]'
                      : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
                  }`}
                >
                  Normal
                </button>
                <button
                  type="button"
                  onClick={() => setStripTimingMode('friday')}
                  className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    stripTimingMode === 'friday'
                      ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610]'
                      : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
                  }`}
                >
                  {timings.fridayDayName}
                </button>
              </div>
            )}

            {timings.hasDifferingPeriods && (
              <label className="min-h-[44px] inline-flex items-center gap-2 cursor-pointer select-none text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D]">
                <input
                  type="checkbox"
                  checked={showFridayOnCards}
                  onChange={(e) => setShowFridayOnCards(e.target.checked)}
                  className="w-4 h-4 accent-[#1B4D3E] dark:accent-[#4E9670] cursor-pointer"
                />
                <span>Show {timings.fridayDayName} on cards</span>
              </label>
            )}
          </div>
        </div>

        {/* Assembly row */}
        {(stripTimingMode === 'friday' ? timings.assemblyTime : timings.normalAssemblyTime) && (
          <div className="w-full py-2.5 px-4 bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-center select-none">
            <span className="text-xs font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              Assembly
            </span>
            <span className="text-xs font-mono tabular-nums text-[#5C5B55] dark:text-[#A6A59D] ml-1.5">
              · {stripTimingMode === 'friday' ? timings.assemblyTime : timings.normalAssemblyTime}
            </span>
          </div>
        )}

        {/* Period grid */}
        <div className="space-y-2.5">
          {renderPeriodGrid(timingsLayout.group1)}

          {timingsLayout.hasBreak && (
            <div className="w-full py-2.5 px-4 rounded-xl border border-dashed border-[#D9B86C] dark:border-[#6B4B16] bg-[#FEF9EB] dark:bg-[#292214] text-center select-none">
              <span className="text-xs font-bold uppercase tracking-wider text-[#92400E] dark:text-[#FBBF24] font-mono tabular-nums">
                {timingsLayout.breakText}
              </span>
            </div>
          )}

          {timingsLayout.hasBreak && timingsLayout.group2.length > 0 && (
            renderPeriodGrid(timingsLayout.group2)
          )}
        </div>

        {/* Hint & Friday note */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2DFD7] dark:border-[#2D302A] text-xs text-[#5C5B55] dark:text-[#A6A59D]">
          <div className="flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
            <span>Tap any period to inspect who teaches each class.</span>
          </div>
          {stripTimingMode === 'friday' && timings.fridayNote && (
            <span className="text-[#1C1D1A] dark:text-[#ECEBE6] font-medium">
              {timings.fridayNote}
            </span>
          )}
        </div>
      </section>

      {/* ---------------- C) CLASSES CARD ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">Classes</h2>
          <span className="text-xs font-medium text-[#7C7A72] dark:text-[#82817A] tabular-nums">
            {filteredClasses.length} of {data.classes.length}
          </span>
        </div>

        {filteredClasses.length === 0 ? (
          <div className="text-center py-8 text-[#7C7A72] dark:text-[#82817A] text-sm">
            No classes match "{search}"
          </div>
        ) : (
          <div className="space-y-5">
            {sectionsGrouped.map((section) => (
              <div key={section.name} className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#7C7A72] dark:text-[#82817A]">
                    {section.name}{section.isOther ? '' : ' Section'}
                  </span>
                  <div className="flex-1 h-px bg-[#E2DFD7] dark:bg-[#2D302A]" />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5">
                  {section.classes.map((cls) => {
                    const cName = cls[0];
                    const incharge = cls[1];
                    return (
                      <button
                        key={cName}
                        type="button"
                        onClick={() => openClassPopup(cName)}
                        className="p-3.5 text-left rounded-xl bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] border border-[#E2DFD7] dark:border-[#2D302A] hover:border-[#1B4D3E]/50 dark:hover:border-[#4E9670]/60 transition-colors group cursor-pointer flex flex-col justify-between gap-2 min-h-[76px]"
                      >
                        <div className="font-bold text-sm text-[#1C1D1A] dark:text-[#ECEBE6] group-hover:text-[#1B4D3E] dark:group-hover:text-[#6BB68E] transition-colors break-words">
                          {cName}
                        </div>
                        <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] break-words">
                          Incharge: {incharge || '—'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ---------------- D) TEACHERS CARD ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">Teachers</h2>
          <span className="text-xs font-medium text-[#7C7A72] dark:text-[#82817A] tabular-nums">
            {filteredTeachers.length} of {baseTeachers.length}
          </span>
        </div>

        {filteredTeachers.length === 0 ? (
          <div className="text-center py-8 text-[#7C7A72] dark:text-[#82817A] text-sm">
            No teachers match "{search}"
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {filteredTeachers.map((t) => {
              const info = data.teacherInfo[t] || { qual: '', rank: '', desig: '' };
              const teachingCount = data.periods.filter(
                (_, pi) => teacherPeriodSummary(t, pi) !== 'Free'
              ).length;
              const totalPeriods = data.periods.length;
              const subLabel = info.qual || info.rank || '';

              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => openTeacherPopup(t)}
                  className="p-3.5 text-left rounded-xl bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] border border-[#E2DFD7] dark:border-[#2D302A] hover:border-[#1B4D3E]/50 dark:hover:border-[#4E9670]/60 transition-colors group cursor-pointer flex flex-col justify-between gap-2.5 min-h-[78px]"
                >
                  <div className="w-full">
                    <div className="font-bold text-sm text-[#1C1D1A] dark:text-[#ECEBE6] group-hover:text-[#1B4D3E] dark:group-hover:text-[#6BB68E] transition-colors break-words">
                      {t}
                    </div>
                    <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 tabular-nums truncate">
                      {teachingCount}/{totalPeriods} periods{subLabel ? ` · ${subLabel}` : ''}
                    </div>
                  </div>

                  {/* Period load bar */}
                  <div className="flex items-center gap-1 h-1.5 w-full">
                    {data.periods.map((_, pi) => {
                      const isTeaching = teacherPeriodSummary(t, pi) !== 'Free';
                      return (
                        <div
                          key={pi}
                          className={`flex-1 h-full rounded-full transition-colors ${
                            isTeaching
                              ? 'bg-[#1B4D3E] dark:bg-[#4E9670]'
                              : 'bg-[#E2DFD7] dark:bg-[#2D302A]'
                          }`}
                        />
                      );
                    })}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ---------------- PORTALED A4 CARD POPUP OVERLAY ---------------- */}
      {typeof document !== 'undefined' && popupItem &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) closePopup();
            }}
            className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-5"
          >
            <div
              role="dialog"
              aria-modal="true"
              className="relative w-full max-w-[calc(100vw-16px)] sm:max-w-xl max-h-[90dvh] bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            >
              {/* POPUP HEADER */}
              <div className="px-4 sm:px-5 py-3 border-b border-[#E2DFD7] dark:border-[#2D302A] flex items-center justify-between gap-2 shrink-0 bg-white dark:bg-[#1A1C19]">
                <div className="flex items-center gap-1.5 min-w-0">
                  {history.length > 0 && (
                    <button
                      type="button"
                      onClick={handleBack}
                      className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] rounded-xl transition-colors cursor-pointer shrink-0"
                      title="Back"
                      aria-label="Back"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                  )}

                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
                      {popupItem.type === 'class'
                        ? `Class ${popupItem.id}`
                        : popupItem.type === 'teacher'
                        ? String(popupItem.id)
                        : `Period ${popupItem.id}`}
                    </h3>
                    <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] truncate tabular-nums">
                      {popupItem.type === 'class' ? (
                        <>
                          Incharge: {data.classes.find(c => c[0] === popupItem.id)?.[1] || '—'} ·{' '}
                          {currentIndex >= 0 ? currentIndex + 1 : 1}/{filteredClasses.length}
                        </>
                      ) : popupItem.type === 'teacher' ? (
                        <>
                          {data.teacherInfo[String(popupItem.id)]?.qual || data.teacherInfo[String(popupItem.id)]?.rank || 'Staff'} ·{' '}
                          {data.periods.length - teacherFreePeriods}/{data.periods.length} periods ·{' '}
                          {currentIndex >= 0 ? currentIndex + 1 : 1}/{filteredTeachers.length}
                        </>
                      ) : (
                        (() => {
                          const pNum = typeof popupItem.id === 'number' ? popupItem.id : Number(popupItem.id);
                          const pIdx = Math.max(0, data.periods.indexOf(pNum));
                          const curItem = timings.periods[pIdx] || timings.periods[0];
                          let pTime = curItem?.normal || '—';
                          if (curItem?.friday !== null && curItem?.friday) {
                            pTime = `${curItem.normal || '—'} / ${curItem.friday}`;
                          }
                          return `${pTime} · ${pIdx + 1}/${data.periods.length} · ${relatedChips.length} free`;
                        })()
                      )}
                    </p>
                  </div>
                </div>

                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={closePopup}
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6] rounded-xl hover:bg-[#EFECE5] dark:hover:bg-[#222520] transition-colors cursor-pointer shrink-0"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* AMBER NOTICE BAR (Teachers free in 4+ periods) */}
              {popupItem.type === 'teacher' && teacherFreePeriods >= 4 && (
                <div className="px-4 sm:px-5 py-2.5 bg-[#FEF9EB] dark:bg-[#292214] border-b border-[#FDE68A] dark:border-[#6B4B16] flex items-center gap-2 text-xs font-semibold text-[#92400E] dark:text-[#FBBF24] shrink-0 tabular-nums">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Free in {teacherFreePeriods} of {data.periods.length} periods.</span>
                </div>
              )}

              {/* SCROLLABLE A4 PREVIEW BODY */}
              <div className="flex-1 overflow-y-auto p-3 sm:p-5 bg-[#F6F5F1] dark:bg-[#111210] flex flex-col items-center">
                <div
                  ref={previewContainerRef}
                  className="w-full flex items-center justify-center overflow-hidden py-1 min-h-[280px]"
                >
                  <div
                    className="bg-white rounded-lg shadow-md border border-[#E2DFD7] dark:border-[#2D302A] origin-top relative shrink-0 overflow-hidden"
                    style={{
                      width: `${794 * previewScale}px`,
                      height: `${1123 * previewScale}px`,
                    }}
                  >
                    <iframe
                      ref={iframeRef}
                      title="Card Preview"
                      srcDoc={iframeDocHtml}
                      className="border-0 pointer-events-none select-none origin-top-left absolute top-0 left-0 max-w-none shrink-0"
                      style={{
                        width: '794px',
                        height: '1123px',
                        transform: `scale(${previewScale})`,
                        transformOrigin: 'top left'
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* RELATED QUICK-JUMP BAR */}
              {relatedChips.length > 0 && (
                <div className="px-4 sm:px-5 py-2 border-t border-[#E2DFD7] dark:border-[#2D302A] bg-[#F6F5F1] dark:bg-[#151714] shrink-0">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                    <span className="text-[11px] font-bold text-[#7C7A72] dark:text-[#82817A] uppercase tracking-wider shrink-0 mr-1">
                      {popupItem.type === 'class' ? 'Teachers:' : popupItem.type === 'teacher' ? 'Classes:' : 'Free staff:'}
                    </span>
                    {relatedChips.map(chip => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => {
                          if (chip.type === 'teacher') navigateToTeacher(String(chip.id));
                          else navigateToClass(String(chip.id));
                        }}
                        className="min-h-[36px] px-3 text-xs font-semibold rounded-lg bg-white dark:bg-[#1A1C19] text-[#1C1D1A] dark:text-[#ECEBE6] border border-[#E2DFD7] dark:border-[#2D302A] hover:border-[#1B4D3E] dark:hover:border-[#4E9670] hover:text-[#1B4D3E] dark:hover:text-[#6BB68E] transition-colors shrink-0 cursor-pointer"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* POPUP FOOTER ACTIONS & PREV/NEXT */}
              <div className="px-2.5 sm:px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] border-t border-[#E2DFD7] dark:border-[#2D302A] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 bg-white dark:bg-[#1A1C19]">
                <button
                  type="button"
                  onClick={() => prevItem && setPopupItem(prevItem)}
                  disabled={!prevItem}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
                  title="Previous (Left Arrow)"
                  aria-label="Previous item"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={handlePrint}
                    disabled={isPrinting}
                    className="min-h-[44px] px-2.5 sm:px-3.5 rounded-xl bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#EFECE5] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isPrinting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                    <span>Print</span>
                  </button>

                  {showSavePdf && (
                    <button
                      type="button"
                      onClick={handleSavePdf}
                      disabled={isSavingPdf}
                      className="min-h-[44px] px-2.5 sm:px-3.5 rounded-xl bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#EFECE5] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      title="Save PDF to Downloads/TimetableGrid"
                    >
                      {isSavingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                      <span>PDF</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleSaveImage}
                    disabled={isSavingImage}
                    className="min-h-[44px] px-2.5 sm:px-3.5 rounded-xl bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#EFECE5] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSavingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                    <span>PNG</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleShare}
                    disabled={isSharing}
                    className="min-h-[44px] px-3 sm:px-4 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSharing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
                    <span>Share</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => nextItem && setPopupItem(nextItem)}
                  disabled={!nextItem}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
                  title="Next (Right Arrow)"
                  aria-label="Next item"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};