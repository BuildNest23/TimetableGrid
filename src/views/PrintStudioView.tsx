import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useTimetable } from '../context/TimetableContext';
import { useToast } from '../context/ToastContext';
import {
  computePrintStudioPages,
  findBestFitFontSize,
  buildPrintableHtml,
  PageLayoutOptions,
  PrintStudioDocType,
  A4_LANDSCAPE,
  A4_PORTRAIT,
  MARGIN_PX,
  PRINT_FONT_FAMILY
} from '../utils/printEngine';
import { esc } from '../utils/printHtml';
import { canSaveNativePdf, saveAsPdf, triggerPrint } from '../utils/printUtils';
import { shareSavedDownload } from '../utils/nativeFiles';
import { exportTimetableToExcel } from '../utils/excelExport';
import {
  Printer,
  CheckSquare,
  Square,
  Layers,
  Sparkles,
  Info,
  ChevronDown,
  AlertTriangle,
  FileSpreadsheet,
  FileDown,
  Loader2,
  Download,
  Scissors
} from 'lucide-react';

export const PrintStudioView: React.FC = () => {
  const {
    data,
    updateData,
    teacherPeriodSummary,
    getTeacherTotalPeriods,
    getLeavesForDate
  } = useTimetable();
  const toast = useToast();

  // Settings state (with persistence into TimetableData)
  const [type, setType] = useState<PrintStudioDocType>('whole');
  const [selectedClass, setSelectedClass] = useState<string>(data.classes[0]?.[0] || '');
  const [selectedTeacher, setSelectedTeacher] = useState<string>(data.teachers[0] || '');
  const [stripsGrid, setStripsGrid] = useState<string>('4x2');
  const [isExportingExcel, setIsExportingExcel] = useState<boolean>(false);
  const [isSavingPdf, setIsSavingPdf] = useState<boolean>(false);
  const showSavePdf = canSaveNativePdf();

  const [fontPt, setFontPt] = useState<number>(() => data.printFontPt || 7.5);
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>(() => data.printOrientation || 'landscape');
  const [showTimes, setShowTimes] = useState<boolean>(() => data.printTimes ?? false);
  const [showBreakCol, setShowBreakCol] = useState<boolean>(() => data.printBreakCol ?? true);
  const [oneSectionPerPage, setOneSectionPerPage] = useState<boolean>(false);

  // Keep selected class/teacher valid if data changes (e.g. backup import or rename)
  useEffect(() => {
    if (data.classes.length > 0 && !data.classes.some(c => c[0] === selectedClass)) {
      setSelectedClass(data.classes[0][0]);
    }
  }, [data.classes, selectedClass]);

  useEffect(() => {
    if (data.teachers.length > 0 && !data.teachers.includes(selectedTeacher)) {
      setSelectedTeacher(data.teachers[0]);
    }
  }, [data.teachers, selectedTeacher]);

  // Class Wise / All Classes layout: 'grid' (Day × Period table) or 'card' (Period | Time | Assignment)
  const CLASS_LAYOUT_KEY = 'printStudioClassLayout';
  const [classLayout, setClassLayout] = useState<'grid' | 'card'>(() => {
    try { return localStorage.getItem(CLASS_LAYOUT_KEY) === 'card' ? 'card' : 'grid'; } catch { return 'grid'; }
  });
  const [cardShowTimes, setCardShowTimes] = useState<boolean>(true);
  const isCardLayout = (type === 'class' || type === 'allclasses') && classLayout === 'card';
  const [cardShowBreak, setCardShowBreak] = useState<boolean>(true);
  const effShowTimes = isCardLayout ? cardShowTimes : showTimes;
  const effShowBreak = isCardLayout ? cardShowBreak : showBreakCol;

  // Saved second header, kept separately for Whole School and All Teachers
  const SUBTITLE_KEY = 'printStudioSecondHeaders';
  const [customSubtitles, setCustomSubtitles] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(SUBTITLE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const supportsSubtitle = type === 'whole' || type === 'allteachers';
  const customSubtitle = supportsSubtitle ? (customSubtitles[type] || '') : '';
  const setCustomSubtitle = (v: string) => {
    setCustomSubtitles(prev => {
      const next = { ...prev, [type]: v };
      try { localStorage.setItem(SUBTITLE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  // Safety reduction & layout error checking
  const [safetyReductionPx, setSafetyReductionPx] = useState<number>(0);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const safetyAttemptRef = useRef<number>(0);
  const [measureKey, setMeasureKey] = useState<number>(0);
  const pageInnerRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Preview container scale state
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [previewScale, setPreviewScale] = useState<number>(0.85);

  useEffect(() => {
    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        setMeasureKey(k => k + 1);
      });
    }
  }, []);

  useEffect(() => {
    if (data.schoolLogo) {
      const img = new Image();
      img.src = data.schoolLogo;
      img.onload = () => setMeasureKey(k => k + 1);
      img.onerror = () => setMeasureKey(k => k + 1);
    }
  }, [data.schoolLogo]);

  const persistChanges = (partial: {
    printFontPt?: number;
    printOrientation?: 'landscape' | 'portrait';
    printTimes?: boolean;
    printBreakCol?: boolean;
  }) => {
    updateData(prev => ({ ...prev, ...partial }), true);
  };

  const resetSafetyState = () => {
    safetyAttemptRef.current = 0;
    setSafetyReductionPx(0);
    setLayoutError(null);
  };

  const handleFontChange = (val: number) => {
    resetSafetyState();
    setFontPt(val);
    persistChanges({ printFontPt: val });
  };

  const handleOrientationChange = (o: 'landscape' | 'portrait') => {
    resetSafetyState();
    setOrientation(o);
    persistChanges({ printOrientation: o });
    if (type === 'teacherstrips') {
      setStripsGrid(o === 'landscape' ? '4x2' : '2x4');
    }
  };

  const handleTypeChange = (t: PrintStudioDocType) => {
    resetSafetyState();
    setType(t);
    if (t === 'teacher' || t === 'schooltimings') {
      setOrientation('portrait');
      persistChanges({ printOrientation: 'portrait' });
    } else if ((t === 'class' || t === 'allclasses') && classLayout === 'card') {
      setOrientation('portrait');
      persistChanges({ printOrientation: 'portrait' });
    } else if (t === 'teacherstrips') {
      setStripsGrid(orientation === 'portrait' ? '2x4' : '4x2');
    }
  };

  const handleStripsGridChange = (g: string) => {
    resetSafetyState();
    setStripsGrid(g);
  };

  const handleClassChange = (c: string) => {
    resetSafetyState();
    setSelectedClass(c);
  };

  const handleTeacherChange = (t: string) => {
    resetSafetyState();
    setSelectedTeacher(t);
  };

  const handleClassLayoutChange = (l: 'grid' | 'card') => {
    resetSafetyState();
    setClassLayout(l);
    try { localStorage.setItem(CLASS_LAYOUT_KEY, l); } catch { /* ignore */ }
    const o = l === 'card' ? 'portrait' : 'landscape';
    setOrientation(o);
    persistChanges({ printOrientation: o });
  };

  const handleToggleTimes = () => {
    resetSafetyState();
    if (isCardLayout) {
      setCardShowTimes(v => !v);
      return;
    }
    const next = !showTimes;
    setShowTimes(next);
    persistChanges({ printTimes: next });
  };

  const handleToggleBreak = () => {
    resetSafetyState();
    if (isCardLayout) {
      setCardShowBreak(v => !v);
      return;
    }
    const next = !showBreakCol;
    setShowBreakCol(next);
    persistChanges({ printBreakCol: next });
  };

  const handleToggleOneSectionPerPage = () => {
    resetSafetyState();
    setOneSectionPerPage(prev => !prev);
  };

  const handleDownloadExcel = async () => {
    setIsExportingExcel(true);
    try {
      const absentTeacher = localStorage.getItem('utAbsentTeacher') || '';
      const result = await exportTimetableToExcel(
        data,
        teacherPeriodSummary,
        getTeacherTotalPeriods,
        absentTeacher,
        getLeavesForDate
      );
      if (result.saved) {
        const saved = result.saved;
        toast.success(`Saved to ${saved.displayPath}`, 5500, {
          label: 'Share',
          onClick: () => {
            void shareSavedDownload(saved, `${data.schoolName || 'School'} Timetable (.xlsx)`);
          }
        });
      } else {
        toast.success('Excel workbook downloaded');
      }
    } catch (err) {
      console.error('Excel export error:', err);
      toast.error('Failed to generate Excel workbook.');
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Layout calculations
  const layoutOpts: PageLayoutOptions = useMemo(() => ({
    type,
    selectedClass,
    selectedTeacher,
    fontPt,
    orientation,
    showTimes: effShowTimes,
    showBreakCol: effShowBreak,
    oneSectionPerPage,
    stripsGrid,
    classLayout,
    teacherPeriodSummary,
    getTeacherTotalPeriods,
    safetyReductionPx
  }), [
    type,
    selectedClass,
    selectedTeacher,
    fontPt,
    orientation,
    effShowTimes,
    effShowBreak,
    oneSectionPerPage,
    stripsGrid,
    classLayout,
    teacherPeriodSummary,
    getTeacherTotalPeriods,
    safetyReductionPx
  ]);

  const rawLayoutResult = useMemo(() => {
    return computePrintStudioPages(data, layoutOpts);
  }, [data, layoutOpts, measureKey]);

  const layoutResult = useMemo(() => {
    const custom = customSubtitle.trim();
    if (!custom) return rawLayoutResult;
    const re = /(letter-spacing:0\.18em;[^"]*">\s*)[\s\S]*?(\s*<\/div>)/;
    const replacement = esc(custom);
    const swap = (html?: string) =>
      html ? html.replace(re, (_m, a, b) => `${a}${replacement}${b}`) : html;
    return {
      ...rawLayoutResult,
      pages: rawLayoutResult.pages.map(pg => ({
        ...pg,
        headerHtml: swap(pg.headerHtml) as string,
        customBodyHtml: swap(pg.customBodyHtml),
      })),
    };
  }, [rawLayoutResult, customSubtitle]);

  const handleAutoFit = (targetPages: number) => {
    resetSafetyState();
    const bestPt = findBestFitFontSize(data, {
      type,
      selectedClass,
      selectedTeacher,
      orientation,
      showTimes: effShowTimes,
      showBreakCol: effShowBreak,
      oneSectionPerPage,
      stripsGrid,
      classLayout,
      teacherPeriodSummary,
      getTeacherTotalPeriods
    }, targetPages);
    handleFontChange(bestPt);
  };

  // Adjust preview scaling via ResizeObserver + window resize
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!container) return;

    const updateScale = () => {
      const containerWidth = Math.max(240, container.clientWidth - 24);
      const targetWidth = orientation === 'landscape' ? A4_LANDSCAPE.width : A4_PORTRAIT.width;
      const calculated = Math.min(1.0, Math.max(0.28, containerWidth / targetWidth));
      setPreviewScale(calculated);
    };

    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(container);
    window.addEventListener('resize', updateScale);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateScale);
    };
  }, [orientation]);

  const printFileTitle = useMemo(() => {
    const school = (data.schoolName || '').trim();
    let what: string;
    switch (type) {
      case 'class': what = `Class ${selectedClass || data.classes[0]?.[0] || ''} Timetable`; break;
      case 'teacher': what = `Teacher ${selectedTeacher || ''} Timetable`; break;
      case 'allclasses': what = 'All Classes Timetable'; break;
      case 'allteachers': what = 'All Teachers Timetable'; break;
      case 'teacherstrips': what = 'Teacher Strips'; break;
      case 'whole': what = 'Whole School Timetable'; break;
      default: what = 'Timetable';
    }
    return `${what.replace(/\s+/g, ' ').trim()}${school ? ' - ' + school : ''}`;
  }, [type, selectedClass, selectedTeacher, data.schoolName, data.classes]);

  const handlePrint = () => {
    const printableHtml = buildPrintableHtml(data, layoutResult, layoutOpts);
    triggerPrint(printableHtml, { orientation, margin: '8mm', title: printFileTitle });
  };

  const handleSavePdf = async () => {
    if (layoutError || isSavingPdf) return;
    setIsSavingPdf(true);
    try {
      const printableHtml = buildPrintableHtml(data, layoutResult, layoutOpts);
      const saved = await saveAsPdf(printableHtml, {
        orientation,
        margin: '8mm',
        title: printFileTitle,
        pageCount: layoutResult.pageCount
      });
      toast.success(`Saved to ${saved.displayPath}`, 5500, {
        label: 'Share',
        onClick: () => {
          void shareSavedDownload(saved, printFileTitle);
        }
      });
    } catch (err) {
      console.error('PDF export error:', err);
      toast.error('Failed to save PDF to Downloads/TimetableGrid.');
    } finally {
      setIsSavingPdf(false);
    }
  };

  const readabilityStatus = useMemo(() => {
    if (fontPt >= 7.0) {
      return {
        label: 'Crisp',
        textClass: 'text-[#1B4D3E] dark:text-[#6BB68E]'
      };
    }
    if (fontPt >= 5.5) {
      return {
        label: 'Compact',
        textClass: 'text-[#92400E] dark:text-[#FBBF24]'
      };
    }
    return {
      label: 'Too small',
      textClass: 'text-[#991B1B] dark:text-[#FCA5A5]'
    };
  }, [fontPt]);

  const pageWidthPx = orientation === 'landscape' ? A4_LANDSCAPE.width : A4_PORTRAIT.width;
  const pageHeightPx = orientation === 'landscape' ? A4_LANDSCAPE.height : A4_PORTRAIT.height;

  // Post-render safety check: compare real scrollHeight with usable page height
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const usableHeightPx = pageHeightPx - MARGIN_PX * 2;
    let maxOverflow = 0;

    for (let i = 0; i < layoutResult.pages.length; i++) {
      const el = pageInnerRefs.current[i];
      if (el) {
        const scrollH = el.scrollHeight;
        if (scrollH > usableHeightPx + 1.5) {
          const overflow = scrollH - usableHeightPx;
          if (overflow > maxOverflow) {
            maxOverflow = overflow;
          }
        }
      }
    }

    const totalRenderedRows = layoutResult.pages.reduce((acc, p) => acc + (p.rowCount || 0), 0);
    const rowsMismatch = totalRenderedRows !== layoutResult.totalExpectedRows;

    if (maxOverflow > 0) {
      if (safetyAttemptRef.current < 5) {
        safetyAttemptRef.current += 1;
        const increment = Math.max(8, Math.ceil(maxOverflow) + 4);
        setSafetyReductionPx(prev => prev + increment);
        return;
      } else {
        setLayoutError('Some rows do not fit, reduce the size');
        return;
      }
    }

    if (rowsMismatch) {
      setLayoutError('Some rows do not fit, reduce the size');
      return;
    }

    setLayoutError(null);
  }, [layoutResult, pageHeightPx]);

  const segActive = 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-2xs border border-[#E2DFD7] dark:border-[#2D302A]';
  const segIdle = 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6] border border-transparent';

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      {/* ---------------- LEFT PANE: CONTROLS ---------------- */}
      <div className="w-full lg:w-80 xl:w-[340px] shrink-0 space-y-4">
        <div className="bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] rounded-2xl p-4 sm:p-5 space-y-5">
          <div className="pb-3 border-b border-[#E2DFD7] dark:border-[#2D302A]">
            <div className="flex items-center gap-2">
              <Printer className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
              <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">Print Studio</h2>
            </div>
            <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
              A4 paper · Live ruled preview
            </p>
          </div>

          {/* Timetable Type */}
          <div className="space-y-3">
            <label className="block text-[11px] font-bold text-[#7C7A72] dark:text-[#82817A] uppercase tracking-wider">
              Document Type
            </label>

            {/* Group 1: Timetables */}
            <div>
              <div className="text-[11px] font-semibold text-[#7C7A72] dark:text-[#82817A] mb-1.5">
                Timetables
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl">
                {[
                  { id: 'whole' as const, label: 'Whole School' },
                  { id: 'allteachers' as const, label: 'All Teachers' },
                  { id: 'class' as const, label: 'Class Wise' },
                  { id: 'teacher' as const, label: 'Teacher Wise' },
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleTypeChange(opt.id)}
                    className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold transition-colors text-center cursor-pointer ${
                      type === opt.id ? segActive : segIdle
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleTypeChange('allclasses')}
                  className={`col-span-2 min-h-[44px] px-2.5 rounded-lg text-xs font-semibold transition-colors text-center cursor-pointer ${
                    type === 'allclasses' ? segActive : segIdle
                  }`}
                >
                  All Classes (one page each)
                </button>
              </div>
            </div>

            {/* Group 2: Sheets */}
            <div>
              <div className="text-[11px] font-semibold text-[#7C7A72] dark:text-[#82817A] mb-1.5">
                Reference Sheets
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl">
                {[
                  { id: 'schooltimings' as const, label: 'School Timings' },
                  { id: 'roster' as const, label: 'Teachers Roster' },
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleTypeChange(opt.id)}
                    className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold transition-colors text-center cursor-pointer ${
                      type === opt.id ? segActive : segIdle
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Group 3: Cut-out */}
            <div>
              <div className="text-[11px] font-semibold text-[#7C7A72] dark:text-[#82817A] mb-1.5">
                Cut-out Strips
              </div>
              <div className="p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl">
                <button
                  type="button"
                  onClick={() => handleTypeChange('teacherstrips')}
                  className={`w-full min-h-[44px] px-2.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                    type === 'teacherstrips' ? segActive : segIdle
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>Teacher Strips</span>
                </button>
              </div>
            </div>

            {/* Layout choice for Class Wise / All Classes */}
            {(type === 'class' || type === 'allclasses') && (
              <div className="pt-1">
                <label className="block text-[11px] font-semibold text-[#7C7A72] dark:text-[#82817A] mb-1.5">
                  Class Layout
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl">
                  {[
                    { id: 'grid' as const, label: 'Grid', hint: 'Days × Periods' },
                    { id: 'card' as const, label: 'Card', hint: 'Period list' },
                  ].map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleClassLayoutChange(opt.id)}
                      className={`min-h-[44px] py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors text-center leading-tight cursor-pointer ${
                        classLayout === opt.id ? segActive : segIdle
                      }`}
                    >
                      <div>{opt.label}</div>
                      <div className="text-[10px] font-normal opacity-75">{opt.hint}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Target Selectors */}
            {type === 'class' && (
              <div className="pt-1">
                <label className="block text-[11px] font-semibold text-[#7C7A72] dark:text-[#82817A] mb-1.5">
                  Select Class
                </label>
                <div className="relative">
                  <select
                    value={selectedClass}
                    onChange={(e) => handleClassChange(e.target.value)}
                    className="w-full min-h-[44px] px-3 pr-9 bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-xs font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] appearance-none focus:outline-none focus:border-[#1B4D3E] dark:focus:border-[#4E9670]"
                  >
                    {data.classes.map(c => (
                      <option key={c[0]} value={c[0]}>{c[0]}{c[1] ? ` (${c[1]})` : ''}</option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-[#7C7A72] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            )}

            {type === 'teacher' && (
              <div className="pt-1">
                <label className="block text-[11px] font-semibold text-[#7C7A72] dark:text-[#82817A] mb-1.5">
                  Select Teacher
                </label>
                <div className="relative">
                  <select
                    value={selectedTeacher}
                    onChange={(e) => handleTeacherChange(e.target.value)}
                    className="w-full min-h-[44px] px-3 pr-9 bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-xs font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] appearance-none focus:outline-none focus:border-[#1B4D3E] dark:focus:border-[#4E9670]"
                  >
                    {data.teachers.map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-[#7C7A72] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            )}
          </div>

          {/* Strips per page grid */}
          {type === 'teacherstrips' && (
            <div className="pt-4 border-t border-[#E2DFD7] dark:border-[#2D302A]">
              <label className="block text-[11px] font-bold text-[#7C7A72] dark:text-[#82817A] uppercase tracking-wider mb-1.5">
                Strips per page
              </label>
              <div className="relative">
                <select
                  value={stripsGrid}
                  onChange={(e) => handleStripsGridChange(e.target.value)}
                  className="w-full min-h-[44px] px-3 pr-9 bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-xs font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] appearance-none focus:outline-none focus:border-[#1B4D3E] dark:focus:border-[#4E9670]"
                >
                  {orientation === 'landscape' ? (
                    <>
                      <option value="4x2">4 × 2 (8 strips per page)</option>
                      <option value="3x2">3 × 2 (6 strips per page)</option>
                      <option value="5x2">5 × 2 (10 strips per page)</option>
                      <option value="4x3">4 × 3 (12 strips per page)</option>
                      <option value="2x2">2 × 2 (4 strips per page)</option>
                    </>
                  ) : (
                    <>
                      <option value="2x4">2 × 4 (8 strips per page)</option>
                      <option value="2x3">2 × 3 (6 strips per page)</option>
                      <option value="2x5">2 × 5 (10 strips per page)</option>
                      <option value="3x4">3 × 4 (12 strips per page)</option>
                      <option value="3x3">3 × 3 (9 strips per page)</option>
                      <option value="2x2">2 × 2 (4 strips per page)</option>
                    </>
                  )}
                </select>
                <ChevronDown className="w-4 h-4 text-[#7C7A72] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          )}

          {/* Size Slider */}
          <div className="pt-4 border-t border-[#E2DFD7] dark:border-[#2D302A]">
            <div className="flex items-center justify-between mb-2">
              <label className="text-[11px] font-bold text-[#7C7A72] dark:text-[#82817A] uppercase tracking-wider">
                Text &amp; Row Size
              </label>
              <span className="text-xs font-mono font-bold tabular-nums text-[#1B4D3E] dark:text-[#6BB68E]">
                {fontPt.toFixed(2)} pt
              </span>
            </div>
            <input
              type="range"
              min={4.0}
              max={16.0}
              step={0.25}
              value={fontPt}
              onChange={(e) => handleFontChange(parseFloat(e.target.value))}
              className="w-full accent-[#1B4D3E] dark:accent-[#4E9670] cursor-pointer h-2 bg-[#EFECE5] dark:bg-[#222520] rounded-lg"
            />
            <div className="flex justify-between text-[10px] text-[#7C7A72] dark:text-[#82817A] mt-1 font-mono tabular-nums">
              <span>4 pt</span>
              <span>8 pt</span>
              <span>12 pt</span>
              <span>16 pt</span>
            </div>

            {type !== 'teacherstrips' && !isCardLayout && (
              <div className="grid grid-cols-2 gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => handleAutoFit(1)}
                  className="min-h-[44px] px-3 bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] hover:text-[#1B4D3E] dark:hover:text-[#6BB68E] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 border border-[#E2DFD7] dark:border-[#2D302A] cursor-pointer"
                  title="Find the largest text size that fits on 1 page"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#1B4D3E] dark:text-[#6BB68E]" />
                  <span>Fit 1 page</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAutoFit(2)}
                  className="min-h-[44px] px-3 bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] hover:text-[#1B4D3E] dark:hover:text-[#6BB68E] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 border border-[#E2DFD7] dark:border-[#2D302A] cursor-pointer"
                  title="Find the largest text size that fits within 2 pages"
                >
                  <Layers className="w-3.5 h-3.5 text-[#1B4D3E] dark:text-[#6BB68E]" />
                  <span>Fit 2 pages</span>
                </button>
              </div>
            )}
          </div>

          {/* Orientation Toggle */}
          <div className="pt-4 border-t border-[#E2DFD7] dark:border-[#2D302A]">
            <label className="block text-[11px] font-bold text-[#7C7A72] dark:text-[#82817A] uppercase tracking-wider mb-2">
              Orientation
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleOrientationChange('landscape')}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-2 border cursor-pointer ${
                  orientation === 'landscape'
                    ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] border-[#1B4D3E] dark:border-[#4E9670]'
                    : 'bg-[#F6F5F1] dark:bg-[#222520] text-[#5C5B55] dark:text-[#A6A59D] border-[#E2DFD7] dark:border-[#2D302A]'
                }`}
              >
                <span className="w-4 h-3 border border-current rounded-[2px] inline-block" />
                <span>Landscape</span>
              </button>
              <button
                type="button"
                onClick={() => handleOrientationChange('portrait')}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-2 border cursor-pointer ${
                  orientation === 'portrait'
                    ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] border-[#1B4D3E] dark:border-[#4E9670]'
                    : 'bg-[#F6F5F1] dark:bg-[#222520] text-[#5C5B55] dark:text-[#A6A59D] border-[#E2DFD7] dark:border-[#2D302A]'
                }`}
              >
                <span className="w-3 h-4 border border-current rounded-[2px] inline-block" />
                <span>Portrait</span>
              </button>
            </div>
          </div>

          {/* Options checkboxes */}
          {(type === 'whole' || type === 'allteachers' || type === 'class' || type === 'teacher' || type === 'allclasses') && (
            <div className="space-y-1 pt-3 border-t border-[#E2DFD7] dark:border-[#2D302A]">
              <button
                type="button"
                onClick={handleToggleTimes}
                className="w-full min-h-[44px] flex items-center gap-2.5 text-left text-xs font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] cursor-pointer"
              >
                {effShowTimes ? (
                  <CheckSquare className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
                ) : (
                  <Square className="w-4 h-4 text-[#7C7A72] shrink-0" />
                )}
                <span>{isCardLayout ? 'Show Time column' : 'Show period times in header'}</span>
              </button>

              {type !== 'teacher' && (
                <button
                  type="button"
                  onClick={handleToggleBreak}
                  className="w-full min-h-[44px] flex items-center gap-2.5 text-left text-xs font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] cursor-pointer"
                >
                  {effShowBreak ? (
                    <CheckSquare className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-[#7C7A72] shrink-0" />
                  )}
                  <span>{isCardLayout ? 'Show hatched break row' : 'Show hatched break column'}</span>
                </button>
              )}

              {type === 'whole' && (
                <button
                  type="button"
                  onClick={handleToggleOneSectionPerPage}
                  className="w-full min-h-[44px] flex items-center gap-2.5 text-left text-xs font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] cursor-pointer"
                >
                  {oneSectionPerPage ? (
                    <CheckSquare className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-[#7C7A72] shrink-0" />
                  )}
                  <span>One section per page</span>
                </button>
              )}
            </div>
          )}

          {/* Print & Save PDF Buttons */}
          {showSavePdf ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handlePrint}
                disabled={!!layoutError}
                className={`min-h-[48px] py-3 px-3 rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-2 ${
                  layoutError
                    ? 'bg-[#EFECE5] dark:bg-[#222520] text-[#7C7A72] dark:text-[#82817A] cursor-not-allowed border border-[#E2DFD7] dark:border-[#2D302A]'
                    : 'bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] cursor-pointer'
                }`}
                title={layoutError ? 'Some rows do not fit, reduce the size before printing' : 'Open Android Print Dialog'}
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>Print</span>
              </button>
              <button
                type="button"
                onClick={handleSavePdf}
                disabled={!!layoutError || isSavingPdf}
                className={`min-h-[48px] py-3 px-3 rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-2 ${
                  layoutError || isSavingPdf
                    ? 'bg-[#EFECE5] dark:bg-[#222520] text-[#7C7A72] dark:text-[#82817A] cursor-not-allowed border border-[#E2DFD7] dark:border-[#2D302A]'
                    : 'bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] cursor-pointer'
                }`}
                title={layoutError ? 'Some rows do not fit, reduce the size before saving PDF' : 'Save PDF to Downloads/TimetableGrid'}
              >
                {isSavingPdf ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" /> : <FileDown className="w-4 h-4 shrink-0" />}
                <span>{isSavingPdf ? 'Saving…' : 'Save PDF'}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handlePrint}
              disabled={!!layoutError}
              className={`w-full min-h-[48px] py-3 px-4 rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-2 ${
                layoutError
                  ? 'bg-[#EFECE5] dark:bg-[#222520] text-[#7C7A72] dark:text-[#82817A] cursor-not-allowed border border-[#E2DFD7] dark:border-[#2D302A]'
                  : 'bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] cursor-pointer'
              }`}
              title={layoutError ? 'Some rows do not fit, reduce the size before printing' : 'Print Timetable'}
            >
              <Printer className="w-4 h-4" />
              <span>Print Timetable</span>
            </button>
          )}
        </div>

        {/* Excel Export Section */}
        <div className="bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
            <div>
              <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">Export to Excel</h3>
              <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D]">Multi-sheet workbook (.xlsx)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDownloadExcel}
            disabled={isExportingExcel}
            className="w-full min-h-[44px] py-2.5 px-4 bg-[#F6F5F1] dark:bg-[#222520] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] font-semibold text-xs rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
            <span>{isExportingExcel ? 'Generating .xlsx...' : 'Download Excel (.xlsx)'}</span>
          </button>
        </div>

        {/* Second header (Whole School & All Teachers only) */}
        {supportsSubtitle && (
          <div className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-5 border border-[#E2DFD7] dark:border-[#2D302A] space-y-2">
            <label
              htmlFor="print-second-header"
              className="text-xs font-bold text-[#1C1D1A] dark:text-[#ECEBE6] flex items-center gap-1.5"
            >
              <Info className="w-3.5 h-3.5 text-[#1B4D3E] dark:text-[#6BB68E]" />
              <span>Second Header</span>
            </label>
            <input
              id="print-second-header"
              type="text"
              value={customSubtitle}
              onChange={(e) => setCustomSubtitle(e.target.value)}
              placeholder="e.g. Whole School Timetable 2026-27"
              className="w-full min-h-[44px] px-3 py-2 text-xs rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] bg-[#F6F5F1] dark:bg-[#222520] text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] focus:outline-none focus:border-[#1B4D3E] dark:focus:border-[#4E9670]"
            />
            <p className="text-[11px] text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed">
              Printed below the school name. Saved automatically; leave empty for the default title.
            </p>
          </div>
        )}
      </div>

      {/* ---------------- RIGHT PANE: LIVE A4 PAPER PREVIEW ---------------- */}
      <div className="flex-1 w-full min-w-0 space-y-3" ref={previewContainerRef}>
        {layoutError && (
          <div className="bg-[#FDF2F2] dark:bg-[#2A1818] border border-[#FECACA] dark:border-[#5C2323] text-[#991B1B] dark:text-[#FCA5A5] px-4 py-3 rounded-2xl text-xs font-semibold flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{layoutError}</span>
          </div>
        )}

        {/* Unboxed tabular status strip */}
        <div className="bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#5C5B55] dark:text-[#A6A59D]">
            <span className={`font-bold font-mono ${readabilityStatus.textClass}`}>
              {fontPt.toFixed(2)} pt ({readabilityStatus.label})
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[#1C1D1A] dark:text-[#ECEBE6]">
              {layoutResult.pageCount} {layoutResult.pageCount === 1 ? 'Page' : 'Pages'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Rows <strong className="text-[#1C1D1A] dark:text-[#ECEBE6]">{layoutResult.totalRowsShown}/{layoutResult.totalExpectedRows}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2 text-[#5C5B55] dark:text-[#A6A59D] font-mono">
            <span>Last page <strong className="text-[#1C1D1A] dark:text-[#ECEBE6]">{layoutResult.lastPageFullness}%</strong></span>
            <span aria-hidden="true">·</span>
            <span>Zoom <strong className="text-[#1C1D1A] dark:text-[#ECEBE6]">{Math.round(previewScale * 100)}%</strong></span>
          </div>
        </div>

        {/* Stacked A4 paper sheets */}
        <div className="space-y-6 pb-8 flex flex-col items-center w-full max-w-full overflow-hidden">
          {layoutResult.pages.map((page) => (
            <div
              key={page.pageNumber}
              style={{
                width: pageWidthPx * previewScale,
                height: pageHeightPx * previewScale,
              }}
              className="relative max-w-full overflow-hidden transition-all duration-150"
            >
              <div
                style={{
                  width: pageWidthPx,
                  height: pageHeightPx,
                  transform: `scale(${previewScale})`,
                  transformOrigin: 'top left',
                  padding: `${MARGIN_PX}px`,
                  boxSizing: 'border-box',
                  fontFamily: PRINT_FONT_FAMILY,
                  lineHeight: 1.2
                }}
                className="bg-white text-black shadow-lg rounded-xs border border-[#CFCBC0] flex flex-col overflow-visible select-text"
              >
                {page.customBodyHtml ? (
                  <div
                    ref={(el) => { pageInnerRefs.current[page.pageNumber - 1] = el; }}
                    className="flex-1 flex flex-col min-h-0 overflow-visible"
                    dangerouslySetInnerHTML={{ __html: page.customBodyHtml }}
                  />
                ) : (
                  <>
                    {page.isFirstPage && (
                      <div
                        dangerouslySetInnerHTML={{ __html: page.headerHtml }}
                        className="shrink-0"
                      />
                    )}

                    <div
                      ref={(el) => { pageInnerRefs.current[page.pageNumber - 1] = el; }}
                      className="flex-1 flex flex-col min-h-0 overflow-visible"
                    >
                      <table
                        style={{
                          width: '100%',
                          height: page.fillPageHeight ? '100%' : undefined,
                          borderCollapse: 'collapse',
                          tableLayout: 'fixed',
                          overflowWrap: 'anywhere',
                          wordBreak: 'break-word',
                          background: '#fff',
                          border: '0.75pt solid #000',
                          fontFamily: PRINT_FONT_FAMILY,
                          lineHeight: 1.2,
                          WebkitPrintColorAdjust: 'exact',
                          printColorAdjust: 'exact'
                        }}
                      >
                        <thead dangerouslySetInnerHTML={{ __html: page.tableHeaderHtml }} />
                        <tbody dangerouslySetInnerHTML={{ __html: page.rowsHtml }} />
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
