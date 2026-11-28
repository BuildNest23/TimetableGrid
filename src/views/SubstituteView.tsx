import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTimetable } from '../context/TimetableContext';
import { useToast } from '../context/ToastContext';
import { useShare } from '../context/ShareContext';
import { DAY_NAMES, SubstituteBoard } from '../types/timetable';
import { formatPeriodsDW } from '../utils/periodsDW';
import { buildSubstituteDoc, SubstituteDocRow } from '../utils/printDocs';
import { createTimetableCanvas } from '../utils/canvasExport';
import { canSaveNativePdf, saveAsPdf, triggerPrint } from '../utils/printUtils';
import { shareSavedDownload } from '../utils/nativeFiles';
import { dateKey } from '../utils/dates';
import { useBackClose } from '../hooks/useBackClose';
import { ConfirmModal, ConfirmDialogOptions } from '../components/ConfirmModal';
import {
  autoFillAssignments,
  candidatesFor,
  dayIndexForDate,
  nextSchoolDayFrom,
  periodsNeedingCover,
  teachingAt,
  tierLabel,
  Candidate,
  SubRules
} from '../utils/substitute';
import {
  Printer,
  FileDown,
  Loader2,
  Download,
  Share2,
  Plus,
  Pencil,
  Trash2,
  X,
  Check,
  Search,
  Sparkles,
  TriangleAlert
} from 'lucide-react';

interface SubstituteViewProps {
  initialTeacher?: string;
  onTeacherHandled?: () => void;
}

type TabId = 'assign' | 'sheet' | 'load' | 'leaves' | 'details';

const TABS: { id: TabId; label: string }[] = [
  { id: 'assign', label: 'Assign' },
  { id: 'sheet', label: 'Sheet' },
  { id: 'load', label: 'Load' },
  { id: 'leaves', label: 'Leaves' },
  { id: 'details', label: 'Details' }
];

const EMPTY_BOARD: SubstituteBoard = { absent: [], assigned: {} };

const CARD = 'bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A]';
const LABEL = 'block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1.5';
const INPUT =
  'w-full min-h-[44px] px-3.5 py-2 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm font-medium text-[#1C1D1A] dark:text-[#ECEBE6] focus:outline-hidden focus:ring-2 focus:ring-[#1B4D3E] dark:focus:ring-[#4E9670]';
const BTN_SOFT =
  'min-h-[44px] px-3.5 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2C3029] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50';

export const SubstituteView: React.FC<SubstituteViewProps> = ({
  initialTeacher,
  onTeacherHandled
}) => {
  const {
    data,
    updateData,
    getTeacherTotalPeriods,
    getLeavesForDate,
    setLeavesForDate,
    getLongLeavesForDate,
    teacherPeriodSummary
  } = useTimetable();
  const toast = useToast();
  const { saveCanvasPng, shareCanvasPng } = useShare();
  const [isSavingPdf, setIsSavingPdf] = useState(false);
  const showSavePdf = canSaveNativePdf();

  const isValidSchoolDay = (key: string): boolean => dayIndexForDate(data, key) >= 0;

  const [leaveDate, setLeaveDate] = useState<string>(() => {
    const stored = data.leaveDate || '';
    if (isValidSchoolDay(stored)) return stored;
    const today = dateKey();
    return isValidSchoolDay(today) ? today : nextSchoolDayFrom(data, today);
  });

  useEffect(() => {
    const today = dateKey();
    const stored = data.leaveDate || '';
    const target = isValidSchoolDay(today) ? today : nextSchoolDayFrom(data, today);
    const storedIsFine = stored && stored >= today && isValidSchoolDay(stored);
    if (!storedIsFine) {
      setLeaveDate(target);
      updateData(prev => ({ ...prev, leaveDate: target }), true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!initialTeacher || !data.teachers.includes(initialTeacher)) return;
    const today = dateKey();
    const target = isValidSchoolDay(today) ? today : leaveDate;
    setLeaveDate(target);
    updateData(prev => {
      const boards = { ...prev.substituteBoards };
      const cur = boards[target] || EMPTY_BOARD;
      if (!cur.absent.includes(initialTeacher)) {
        boards[target] = { ...cur, absent: [...cur.absent, initialTeacher] };
      }
      return { ...prev, leaveDate: target, substituteBoards: boards };
    }, true);
    onTeacherHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTeacher]);

  const dayIdx = useMemo(() => dayIndexForDate(data, leaveDate), [data, leaveDate]);
  const isDayInWeek = dayIdx >= 0;

  const board = data.substituteBoards[leaveDate] || EMPTY_BOARD;
  const absent = useMemo(() => board.absent.filter(t => data.teachers.includes(t)), [board.absent, data.teachers]);
  const assigned = board.assigned;

  const writeBoard = (fn: (b: SubstituteBoard) => SubstituteBoard) => {
    updateData(prev => {
      const cur = prev.substituteBoards[leaveDate] || EMPTY_BOARD;
      const next = fn(cur);
      const boards = { ...prev.substituteBoards };
      if (!next.absent.length && !Object.keys(next.assigned).length) delete boards[leaveDate];
      else boards[leaveDate] = next;
      return { ...prev, substituteBoards: boards };
    });
  };

  const onLeaveAll = useMemo(() => getLeavesForDate(leaveDate), [getLeavesForDate, leaveDate]);
  const longLeavesOnDate = useMemo(() => getLongLeavesForDate(leaveDate), [getLongLeavesForDate, leaveDate]);
  const otherLeaves = useMemo(() => onLeaveAll.filter(t => !absent.includes(t)), [onLeaveAll, absent]);

  const showWorkloadCol = data.substituteRecommendWorkload !== false;
  const showGroupCol = data.substituteRecommendGroup !== false;
  const rules: SubRules = {
    workload: showWorkloadCol,
    group: showGroupCol,
    nonTeaching: !!data.substituteIncludeNonTeaching
  };

  const baseArgs = {
    data,
    dayIdx,
    absentList: absent,
    onLeave: onLeaveAll,
    rules,
    getLoad: getTeacherTotalPeriods
  };

  const fmtLoad = (n: number) => formatPeriodsDW(n, data.daysPerWeek, data.periodsDisplay);
  const infoLine = (t: string) => {
    const i = data.teacherInfo[t];
    return i ? [i.rank, i.qual].filter(Boolean).join(' ') : '';
  };

  const [tab, setTab] = useState<TabId>('assign');
  const [pick, setPick] = useState<{ abs: string; pi: number } | null>(null);
  const [pickSearch, setPickSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [leaveMode, setLeaveMode] = useState<'short' | 'long'>('short');

  const [showLongLeaveForm, setShowLongLeaveForm] = useState(false);
  const [editingLongLeaveId, setEditingLongLeaveId] = useState<string | null>(null);
  const [llTeacher, setLlTeacher] = useState<string>(data.teachers[0] || '');
  const [llFrom, setLlFrom] = useState<string>(dateKey());
  const [llTo, setLlTo] = useState<string>('');
  const [llReason, setLlReason] = useState<string>('');

  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    options: ConfirmDialogOptions;
    action?: () => void;
  }>({
    isOpen: false,
    options: { message: '' }
  });

  const sheetOpen = !!pick || addOpen;
  useEffect(() => {
    document.body.style.overflow = sheetOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [sheetOpen]);

  const addAbsent = (t: string) =>
    writeBoard(b => (b.absent.includes(t) ? b : { ...b, absent: [...b.absent, t] }));

  const removeAbsent = (t: string) =>
    writeBoard(b => {
      const nextAssigned = { ...b.assigned };
      delete nextAssigned[t];
      return { absent: b.absent.filter(x => x !== t), assigned: nextAssigned };
    });

  const setCover = (abs: string, pi: number, sub: string | null) =>
    writeBoard(b => {
      const per = { ...(b.assigned[abs] || {}) };
      if (sub) per[String(pi)] = sub;
      else delete per[String(pi)];
      const nextAssigned = { ...b.assigned };
      if (Object.keys(per).length) nextAssigned[abs] = per;
      else delete nextAssigned[abs];
      return { ...b, assigned: nextAssigned };
    });

  const clearAssignments = (abs: string) =>
    writeBoard(b => {
      const nextAssigned = { ...b.assigned };
      delete nextAssigned[abs];
      return { ...b, assigned: nextAssigned };
    });

  const needCount = (abs: string) => periodsNeedingCover(data, abs, dayIdx).length;
  const doneCount = (abs: string) =>
    periodsNeedingCover(data, abs, dayIdx).filter(pi => assigned[abs]?.[String(pi)]).length;

  const handleAutoFill = () => {
    if (!absent.length) return;
    const before = absent.reduce((n, a) => n + doneCount(a), 0);
    const total = absent.reduce((n, a) => n + needCount(a), 0);
    const next = autoFillAssignments({ ...baseArgs, absentList: absent }, assigned);
    writeBoard(b => ({ ...b, assigned: next }));
    const after = absent.reduce(
      (n, a) => n + periodsNeedingCover(data, a, dayIdx).filter(pi => next[a]?.[String(pi)]).length,
      0
    );
    const filled = after - before;
    const left = total - after;
    if (filled === 0 && left === 0) {
      toast.info('All periods are already covered.');
    } else {
      toast.success(
        `Filled ${filled} period${filled === 1 ? '' : 's'}${left > 0 ? ` · ${left} uncovered` : ''}`
      );
    }
  };

  const cellIssue = (abs: string, pi: number): string => {
    const sub = assigned[abs]?.[String(pi)];
    if (!sub) return '';
    const c = candidatesFor({ ...baseArgs, absentTeacher: abs, pi, assigned }).find(x => x.teacher === sub);
    if (!c) {
      if (absent.includes(sub)) return `${sub} is absent`;
      if (onLeaveAll.includes(sub)) return `${sub} is on leave`;
      if (!data.teachers.includes(sub)) return 'Teacher no longer exists';
      return `${sub} is not available`;
    }
    if (c.busyWith) return `${sub} is teaching ${c.busyWith}`;
    if (c.takenFor) return `${sub} also covers for ${c.takenFor}`;
    return '';
  };

  const docRows = (abs: string): SubstituteDocRow[] =>
    data.periods.map((p, pi) => {
      const info = teachingAt(data, abs, pi, dayIdx).join(', ');
      const empty: SubstituteDocRow = {
        period: p, info: '', isFree: true, assigned: '', bestName: '', bestLoad: '', groupMatches: [], freeList: []
      };
      if (!info) return empty;
      const cands = candidatesFor({ ...baseArgs, absentTeacher: abs, pi, assigned });
      const free = cands.filter(c => c.available);
      const byLoad = [...free].sort((x, y) => x.load + x.coversToday - (y.load + y.coversToday) || x.teacher.localeCompare(y.teacher));
      const byGroup = [...free].sort((x, y) => x.tier - y.tier || x.load - y.load || x.teacher.localeCompare(y.teacher));
      const best = byLoad[0];
      return {
        period: p,
        info,
        isFree: false,
        assigned: assigned[abs]?.[String(pi)] || '',
        bestName: best ? best.teacher : '',
        bestLoad: best ? fmtLoad(best.load + best.coversToday) : '',
        groupMatches: byGroup.slice(0, 4).map(c => ({
          teacher: c.teacher,
          rank: data.teacherInfo[c.teacher]?.rank || '',
          qual: data.teacherInfo[c.teacher]?.qual || ''
        })),
        freeList: byLoad.map(c => ({ teacher: c.teacher, load: fmtLoad(c.load + c.coversToday) }))
      };
    });

  const buildSheetHtml = (variant: 'print' | 'png') =>
    buildSubstituteDoc(
      data,
      {
        dateLabel: leaveDate,
        dayName: DAY_NAMES[dayIdx] || '',
        otherLeaves,
        showWorkload: showWorkloadCol,
        showGroup: showGroupCol,
        absent: absent.map(a => ({ name: a, rows: docRows(a) }))
      },
      variant
    );

  const buildPlainTextSummary = () => {
    const lines = [
      `${data.schoolName || 'School'} — Substitute Sheet (${DAY_NAMES[dayIdx] || ''} ${leaveDate})`
    ];
    absent.forEach(a => {
      lines.push(`\nAbsent: ${a}`);
      const need = periodsNeedingCover(data, a, dayIdx);
      if (!need.length) {
        lines.push('  No periods to cover');
      } else {
        need.forEach(pi => {
          const sub = assigned[a]?.[String(pi)] || 'Unassigned';
          const cls = teachingAt(data, a, pi, dayIdx).join(', ');
          lines.push(`  P${data.periods[pi]} (${cls}): ${sub}`);
        });
      }
    });
    return lines.join('\n');
  };

  const handlePrint = () => {
    if (!absent.length) {
      toast.error('Add an absent teacher first.');
      return;
    }
    triggerPrint(buildSheetHtml('print'), {
      orientation: 'portrait',
      printSize: 'm',
      title: `Substitute Sheet - ${absent.join(', ')} - ${leaveDate}`
    });
  };

  const handleSavePdf = async () => {
    if (!absent.length) {
      toast.error('Add an absent teacher first.');
      return;
    }
    if (isSavingPdf) return;
    setIsSavingPdf(true);
    try {
      const title = `Substitute Sheet - ${absent.join(', ')} - ${leaveDate}`;
      const saved = await saveAsPdf(buildSheetHtml('print'), {
        orientation: 'portrait',
        printSize: 'm',
        title
      });
      toast.success(`Saved to ${saved.displayPath}`, 5500, {
        label: 'Share',
        onClick: () => {
          void shareSavedDownload(saved, title);
        }
      });
    } catch (err) {
      console.error('Substitute PDF export failed:', err);
      toast.error('Could not save Substitute PDF.');
    } finally {
      setIsSavingPdf(false);
    }
  };

  const handleExportImage = async (share: boolean) => {
    if (!absent.length) {
      toast.error('Add an absent teacher first.');
      return;
    }
    setIsExporting(true);
    try {
      const canvas = await createTimetableCanvas('substitute', data, {
        selectedClass: '',
        selectedTeacher: absent[0],
        absentTeacher: absent[0],
        teacherPeriodSummary,
        teacherTotalPeriods: getTeacherTotalPeriods,
        getLeavesForDate,
        docHtml: buildSheetHtml('png')
      });
      const safeName = absent.map(a => a.replace(/\s+/g, '-')).join('_');
      const fileName = `TimetableGrid-Substitute-${safeName}-${leaveDate}.png`;
      if (share) {
        await shareCanvasPng({
          canvas,
          fileName,
          title: `Substitute Board — ${absent.join(', ')}`,
          fallbackText: buildPlainTextSummary()
        });
      } else {
        await saveCanvasPng(canvas, fileName);
      }
    } catch (err) {
      console.error('Substitute image export error:', err);
      toast.error('Failed to generate substitute board image.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleToggleShortLeave = (teacher: string, checked: boolean) => {
    const cur = onLeaveAll.filter(t => !longLeavesOnDate.some(ll => ll.teacher === t));
    setLeavesForDate(leaveDate, checked ? [...cur, teacher] : cur.filter(t => t !== teacher));
  };

  const handleSaveLongLeave = () => {
    if (!llTeacher || !llFrom) {
      toast.error('Please select a teacher and start date.');
      return;
    }
    if (llTo && llFrom > llTo) {
      toast.error('Start date must be before end date.');
      return;
    }
    updateData(prev => {
      let nextLong = [...(prev.longLeaves || [])];
      if (editingLongLeaveId) {
        nextLong = nextLong.map(ll =>
          ll.id === editingLongLeaveId ? { ...ll, teacher: llTeacher, from: llFrom, to: llTo, reason: llReason } : ll
        );
      } else {
        nextLong.push({ id: `ll_${Date.now().toString(36)}`, teacher: llTeacher, from: llFrom, to: llTo, reason: llReason });
      }
      return { ...prev, longLeaves: nextLong };
    });
    setShowLongLeaveForm(false);
    setEditingLongLeaveId(null);
    setLlReason('');
    setLlTo('');
    toast.success('Long leave saved');
  };

  const handleRemoveLongLeave = (id: string) => {
    updateData(prev => ({ ...prev, longLeaves: (prev.longLeaves || []).filter(ll => ll.id !== id) }));
    toast.info('Long leave removed');
  };

  const needsCoverNotAdded = useMemo(
    () =>
      onLeaveAll.filter(
        t => data.teachers.includes(t) && !absent.includes(t) && periodsNeedingCover(data, t, dayIdx).length > 0
      ),
    [onLeaveAll, absent, data, dayIdx]
  );

  const candidateHintText = (c: Candidate, isBest: boolean): string => {
    const parts: string[] = [];
    if (isBest) parts.push('Best');
    if (c.available && rules.group && tierLabel(c.tier)) parts.push(tierLabel(c.tier));
    if (c.available && c.coversToday > 0) parts.push(`${c.coversToday} today`);
    return parts.join(' · ');
  };

  const renderAssign = () => (
    <div className="space-y-4">
      <div className={`${CARD} p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
        <p className="text-xs sm:text-sm text-[#5C5B55] dark:text-[#A6A59D]">
          Pick a substitute per period, or auto-fill every uncovered period using balanced workload.
        </p>
        <button
          type="button"
          onClick={handleAutoFill}
          disabled={!absent.length}
          className="shrink-0 min-h-[44px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          <Sparkles className="w-4 h-4" />
          <span>Auto-fill all</span>
        </button>
      </div>

      {needsCoverNotAdded.length > 0 && (
        <div className="p-4 bg-[#FEF9EB] dark:bg-[#292214] border border-[#FDE68A] dark:border-[#6B4B16] rounded-2xl text-xs text-[#92400E] dark:text-[#FBBF24] space-y-2">
          <div className="font-semibold">Marked on leave today but not yet in the absent board:</div>
          <div className="flex flex-wrap gap-2">
            {needsCoverNotAdded.map(t => (
              <button
                key={t}
                type="button"
                onClick={() => addAbsent(t)}
                className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#1A1C19] border border-[#F59E0B]/50 font-semibold text-[#92400E] dark:text-[#FBBF24]"
              >
                + Add {t}
              </button>
            ))}
          </div>
        </div>
      )}

      {!absent.length && (
        <div className={`${CARD} p-6 text-sm text-[#7C7A72] text-center`}>
          Add an absent teacher above to start planning cover.
        </div>
      )}

      {absent.map(a => {
        const need = periodsNeedingCover(data, a, dayIdx);
        const done = need.filter(pi => assigned[a]?.[String(pi)]).length;
        const freePeriods = data.periods.filter((_, pi) => !need.includes(pi));
        return (
          <div key={a} className={`${CARD} p-4 sm:p-5`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">{a}</div>
                <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] tabular-nums mt-0.5">
                  {[
                    infoLine(a) || 'No group set',
                    need.length ? `${done} of ${need.length} covered` : 'No periods to cover'
                  ].join(' · ')}
                </div>
              </div>
              {done > 0 && (
                <button
                  type="button"
                  onClick={() => clearAssignments(a)}
                  className="min-h-[44px] px-2 text-xs font-semibold text-[#991B1B] dark:text-[#F87171] hover:underline shrink-0"
                >
                  Clear picks
                </button>
              )}
            </div>

            <div className="h-1.5 bg-[#EFECE5] dark:bg-[#222520] rounded-full overflow-hidden mt-3">
              <div
                className="h-full bg-[#1B4D3E] dark:bg-[#4E9670] transition-all"
                style={{ width: `${need.length ? (done / need.length) * 100 : 0}%` }}
              />
            </div>

            <div className="mt-3 divide-y divide-[#EFECE5] dark:divide-[#242722]">
              {need.map(pi => {
                const sub = assigned[a]?.[String(pi)];
                const issue = cellIssue(a, pi);
                return (
                  <div key={pi} className="py-2.5">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E] grid place-items-center font-mono font-bold text-xs tabular-nums shrink-0">
                        P{data.periods[pi]}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
                          {teachingAt(data, a, pi, dayIdx).join(', ')}
                        </div>
                        <div className="text-xs text-[#7C7A72] dark:text-[#82817A]">Needs cover</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPickSearch('');
                          setPick({ abs: a, pi });
                        }}
                        className={`min-h-[44px] min-w-[120px] max-w-[180px] truncate px-3 rounded-xl text-xs sm:text-sm text-left font-semibold border transition-colors ${
                          sub && issue
                            ? 'bg-[#FDF2F2] dark:bg-[#2A1818] border-[#FECACA] dark:border-[#5C2323] text-[#991B1B] dark:text-[#FCA5A5]'
                            : sub
                              ? 'bg-[#E6F0EC] dark:bg-[#192C23] border-[#C6DDD3] dark:border-[#264234] text-[#1B4D3E] dark:text-[#6BB68E]'
                              : 'bg-[#F6F5F1] dark:bg-[#111210] border-dashed border-[#C7C3B8] dark:border-[#3A3E36] text-[#5C5B55] dark:text-[#A6A59D]'
                        }`}
                      >
                        {sub || 'Pick teacher'}
                      </button>
                    </div>
                    {issue && (
                      <div className="mt-1.5 ml-12 flex items-start gap-1.5 text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5]">
                        <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{issue}. Choose another teacher.</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {need.length > 0 && freePeriods.length > 0 && (
              <div className="text-xs text-[#7C7A72] dark:text-[#82817A] mt-2 pt-2.5 border-t border-[#EFECE5] dark:border-[#242722] tabular-nums">
                Free periods: {freePeriods.map(p => `P${p}`).join(', ')} · no cover needed
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderSheet = () => {
    if (!absent.length) {
      return <div className={`${CARD} p-6 text-sm text-[#7C7A72] text-center`}>Add an absent teacher first.</div>;
    }
    const rowsNeeded = data.periods
      .map((p, pi) => ({ p, pi }))
      .filter(({ pi }) => absent.some(a => teachingAt(data, a, pi, dayIdx).length > 0));
    return (
      <div className={`${CARD} overflow-hidden`}>
        <div className="px-4 py-3.5 border-b border-[#E2DFD7] dark:border-[#2D302A] flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">Substitute Sheet</h3>
          <span className="text-xs text-[#5C5B55] dark:text-[#A6A59D] tabular-nums">
            {DAY_NAMES[dayIdx] ? `${DAY_NAMES[dayIdx]} · ` : ''}{leaveDate}
          </span>
        </div>
        {rowsNeeded.length === 0 ? (
          <div className="p-6 text-sm text-[#7C7A72]">No periods need cover on this date.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#EFECE5] dark:bg-[#222520]">
                <tr>
                  <th className="py-3 px-3.5 font-bold text-[#5C5B55] dark:text-[#A6A59D] border-b border-r border-[#E2DFD7] dark:border-[#2D302A]">
                    Period
                  </th>
                  {absent.map(a => (
                    <th key={a} className="py-3 px-3.5 font-bold text-[#1C1D1A] dark:text-[#ECEBE6] border-b border-r last:border-r-0 border-[#E2DFD7] dark:border-[#2D302A]">
                      {a}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
                {rowsNeeded.map(({ p, pi }) => (
                  <tr key={pi}>
                    <td className="py-3 px-3.5 font-mono font-bold text-[#1C1D1A] dark:text-[#ECEBE6] border-r border-[#EFECE5] dark:border-[#242722] tabular-nums">
                      P{p}
                    </td>
                    {absent.map(a => {
                      const info = teachingAt(data, a, pi, dayIdx).join(', ');
                      const sub = assigned[a]?.[String(pi)];
                      return (
                        <td key={a} className="py-3 px-3.5 align-top border-r last:border-r-0 border-[#EFECE5] dark:border-[#242722]">
                          {!info ? (
                            <span className="text-[#7C7A72]">—</span>
                          ) : sub ? (
                            <>
                              <div className="font-semibold text-sm text-[#1C1D1A] dark:text-[#ECEBE6]">{sub}</div>
                              <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D]">{info}</div>
                            </>
                          ) : (
                            <span className="text-[#991B1B] dark:text-[#F87171] font-semibold">Not assigned</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  const renderLoad = () => {
    const covers: Record<string, string[]> = {};
    absent.forEach(a => {
      Object.entries(assigned[a] || {}).forEach(([pi, t]) => {
        (covers[t] = covers[t] || []).push(`P${data.periods[Number(pi)]} for ${a}`);
      });
    });
    const names = Object.keys(covers).sort((x, y) => covers[y].length - covers[x].length || x.localeCompare(y));
    return (
      <div className={`${CARD} p-4 sm:p-5`}>
        <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">Cover Load Distribution</h3>
        <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 mb-3">
          Verify extra cover periods stay balanced across staff.
        </p>
        {names.length === 0 ? (
          <div className="text-sm text-[#7C7A72] py-4">No cover assigned yet.</div>
        ) : (
          <div className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
            {names.map(t => (
              <div key={t} className="py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-[#1C1D1A] dark:text-[#ECEBE6]">{t}</div>
                  <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 tabular-nums">
                    Own load {fmtLoad(getTeacherTotalPeriods(t))} · {covers[t].join(', ')}
                  </div>
                </div>
                <span className="text-xs font-mono font-bold text-[#1B4D3E] dark:text-[#6BB68E] shrink-0 tabular-nums">
                  {covers[t].length} cover{covers[t].length > 1 ? 's' : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderLeaves = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] sm:max-w-md">
        {(['short', 'long'] as const).map(m => (
          <button
            key={m}
            type="button"
            onClick={() => setLeaveMode(m)}
            className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
              leaveMode === m
                ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
                : 'text-[#5C5B55] dark:text-[#A6A59D]'
            }`}
          >
            {m === 'short' ? 'Short leave (this date)' : 'Long leave'}
          </button>
        ))}
      </div>

      {leaveMode === 'short' ? (
        <div className={`${CARD} p-4 sm:p-5`}>
          <div className="flex items-start justify-between gap-3 mb-2">
            <div>
              <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tabular-nums">
                On leave · {leaveDate}
              </h3>
              <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
                Staff toggled on leave are excluded from substitute recommendations.
              </p>
            </div>
            {onLeaveAll.length > longLeavesOnDate.length && (
              <button
                type="button"
                onClick={() =>
                  setConfirmState({
                    isOpen: true,
                    options: {
                      title: 'Clear Short Leaves?',
                      message: `Remove all short-leave marks for ${leaveDate}?`,
                      danger: true,
                      confirmText: 'Clear All'
                    },
                    action: () => {
                      setLeavesForDate(leaveDate, []);
                      toast.info('Short leaves cleared');
                    }
                  })
                }
                className="min-h-[44px] px-2 text-xs font-semibold text-[#991B1B] dark:text-[#F87171] hover:underline shrink-0"
              >
                Clear all
              </button>
            )}
          </div>
          <div className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
            {data.teachers.map(t => {
              const isLong = longLeavesOnDate.some(ll => ll.teacher === t);
              const isShort = onLeaveAll.includes(t) && !isLong;
              const onLeave = isLong || isShort;
              const teachesToday = periodsNeedingCover(data, t, dayIdx).length > 0;
              const inList = absent.includes(t);
              return (
                <div key={t} className="flex items-center gap-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">{t}</div>
                    <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] truncate">
                      {[infoLine(t) || 'No group', inList ? 'in absent board' : '', isLong ? 'long leave' : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  {onLeave && !inList && teachesToday && (
                    <button
                      type="button"
                      onClick={() => addAbsent(t)}
                      className="min-h-[44px] px-2.5 text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] hover:underline"
                    >
                      Add to board
                    </button>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={onLeave}
                    aria-label={`On leave: ${t}`}
                    disabled={isLong}
                    onClick={() => handleToggleShortLeave(t, !isShort)}
                    className={`min-h-[44px] px-1 flex items-center shrink-0 ${isLong ? 'opacity-50 cursor-not-allowed' : ''}`}
                  >
                    <span
                      className={`relative inline-block w-11 h-6 rounded-full transition-colors ${
                        onLeave ? 'bg-[#1B4D3E] dark:bg-[#4E9670]' : 'bg-[#D6D3CB] dark:bg-[#3A3E36]'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
                          onLeave ? 'left-[22px]' : 'left-0.5'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={`${CARD} p-4 sm:p-5`}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tabular-nums">
                Long-term leaves · {data.longLeaves.length}
              </h3>
              <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D]">
                Extended medical, pilgrimage, or official duty leave
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowLongLeaveForm(!showLongLeaveForm);
                setEditingLongLeaveId(null);
              }}
              className={BTN_SOFT}
            >
              <Plus className="w-4 h-4" />
              <span>{showLongLeaveForm ? 'Close' : 'Add'}</span>
            </button>
          </div>

          {showLongLeaveForm && (
            <div className="pt-3 pb-4 mb-3 border-y border-[#E2DFD7] dark:border-[#2D302A] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL}>Teacher</label>
                  <select value={llTeacher} onChange={e => setLlTeacher(e.target.value)} className={INPUT}>
                    {data.teachers.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL}>Reason (optional)</label>
                  <input type="text" value={llReason} onChange={e => setLlReason(e.target.value)} placeholder="e.g. Medical / Training" className={INPUT} />
                </div>
                <div>
                  <label className={LABEL}>From date *</label>
                  <input type="date" value={llFrom} onChange={e => setLlFrom(e.target.value)} className={INPUT} />
                </div>
                <div>
                  <label className={LABEL}>To date (optional)</label>
                  <input type="date" value={llTo} onChange={e => setLlTo(e.target.value)} className={INPUT} />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleSaveLongLeave}
                  className="min-h-[44px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] text-white dark:text-[#0B1610] rounded-xl text-xs font-semibold"
                >
                  {editingLongLeaveId ? 'Update leave' : 'Save leave'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLongLeaveForm(false);
                    setEditingLongLeaveId(null);
                  }}
                  className={BTN_SOFT}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {data.longLeaves.length === 0 ? (
            <div className="text-sm text-[#7C7A72] py-3">No long-term leaves recorded.</div>
          ) : (
            <div className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
              {data.longLeaves.map(ll => {
                const activeNow = leaveDate >= ll.from && (!ll.to || leaveDate <= ll.to);
                const inList = absent.includes(ll.teacher);
                const teachesToday = periodsNeedingCover(data, ll.teacher, dayIdx).length > 0;
                return (
                  <div key={ll.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
                        {ll.teacher}
                        {activeNow && (
                          <span className="text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] ml-2">
                            · Active
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] tabular-nums">
                        {ll.from} → {ll.to || 'open-ended'}
                        {ll.reason && ` · ${ll.reason}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {activeNow && !inList && teachesToday && (
                        <button
                          type="button"
                          onClick={() => addAbsent(ll.teacher)}
                          className="min-h-[44px] px-2 text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E]"
                        >
                          Add to board
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Edit leave"
                        onClick={() => {
                          setEditingLongLeaveId(ll.id);
                          setLlTeacher(ll.teacher);
                          setLlFrom(ll.from);
                          setLlTo(ll.to);
                          setLlReason(ll.reason);
                          setShowLongLeaveForm(true);
                        }}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] rounded-xl"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Remove leave"
                        onClick={() => handleRemoveLongLeave(ll.id)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#991B1B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1818] rounded-xl"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );

  const renderDetails = () => {
    if (!absent.length) {
      return <div className={`${CARD} p-6 text-sm text-[#7C7A72] text-center`}>Add an absent teacher first.</div>;
    }
    return (
      <div className="space-y-4">
        {absent.map(a => (
          <div key={a} className={`${CARD} overflow-hidden`}>
            <div className="px-4 py-3.5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
              <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">Coverage details · {a}</h3>
              <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D]">
                Workload recommendation, matching group/grade, and all free teachers per period.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#EFECE5] dark:bg-[#222520] border-b border-[#E2DFD7] dark:border-[#2D302A]">
                  <tr>
                    <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D] w-36">Period</th>
                    {showWorkloadCol && <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D] w-44">Recommended</th>}
                    {showGroupCol && <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D] w-52">By group (1–4)</th>}
                    <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D]">Free staff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
                  {periodsNeedingCover(data, a, dayIdx).map(pi => {
                    const free = candidatesFor({ ...baseArgs, absentTeacher: a, pi, assigned: {} }).filter(c => c.available);
                    const byLoad = [...free].sort((x, y) => x.load - y.load || x.teacher.localeCompare(y.teacher));
                    const byGroup = [...free].sort((x, y) => x.tier - y.tier || x.load - y.load || x.teacher.localeCompare(y.teacher)).slice(0, 4);
                    return (
                      <tr key={pi}>
                        <td className="py-3 px-4 align-top tabular-nums">
                          <div className="font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">Period {data.periods[pi]}</div>
                          <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">{teachingAt(data, a, pi, dayIdx).join(', ')}</div>
                        </td>
                        {showWorkloadCol && (
                          <td className="py-3 px-4 align-top font-semibold text-[#1B4D3E] dark:text-[#6BB68E] tabular-nums">
                            {byLoad[0] ? `${byLoad[0].teacher} (${fmtLoad(byLoad[0].load)})` : 'No free teacher'}
                          </td>
                        )}
                        {showGroupCol && (
                          <td className="py-3 px-4 align-top space-y-1">
                            {byGroup.length === 0 ? (
                              <span className="text-[#7C7A72]">—</span>
                            ) : (
                              byGroup.map((c, i) => (
                                <div key={c.teacher} className="leading-snug">
                                  <span className="font-semibold text-[#1C1D1A] dark:text-[#ECEBE6]">{i + 1}. {c.teacher}</span>
                                  <span className="text-[#7C7A72] ml-1">({infoLine(c.teacher) || 'No group'})</span>
                                </div>
                              ))
                            )}
                          </td>
                        )}
                        <td className="py-3 px-4 align-top text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed tabular-nums">
                          {byLoad.map(c => `${c.teacher} (${fmtLoad(c.load)})`).join(', ') || 'No teachers available'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderPickSheet = () => {
    if (!pick) return null;
    const { abs, pi } = pick;
    const cur = assigned[abs]?.[String(pi)];
    const list = candidatesFor({ ...baseArgs, absentTeacher: abs, pi, assigned });
    const bestTeacher = list.find(c => c.available)?.teacher;
    const q = pickSearch.trim().toLowerCase();
    const shown = q ? list.filter(c => c.teacher.toLowerCase().includes(q)) : list;
    const close = () => setPick(null);
    return (
      <Sheet title={`Cover P${data.periods[pi]} for ${abs}`} subtitle={teachingAt(data, abs, pi, dayIdx).join(', ')} onClose={close}>
        <SearchBox value={pickSearch} onChange={setPickSearch} placeholder="Search teacher..." />
        <div className="flex-1 overflow-y-auto p-2 divide-y divide-[#EFECE5] dark:divide-[#242722]">
          {cur && (
            <button
              type="button"
              onClick={() => { setCover(abs, pi, null); close(); }}
              className="w-full min-h-[48px] px-4 py-2.5 text-left text-sm font-semibold text-[#991B1B] dark:text-[#F87171] rounded-xl hover:bg-[#FDF2F2] dark:hover:bg-[#2A1818]"
            >
              Remove {cur}
            </button>
          )}
          {shown.map(c => {
            const reason = c.busyWith
              ? `Teaching ${c.busyWith}`
              : c.takenFor
                ? `Covering for ${c.takenFor}`
                : `${c.coversToday ? `${c.coversToday} covers today` : 'Free'} · load ${fmtLoad(c.load)}`;
            const hint = candidateHintText(c, c.teacher === bestTeacher);
            const selected = c.teacher === cur;
            return (
              <button
                key={c.teacher}
                type="button"
                disabled={!c.available}
                onClick={() => { setCover(abs, pi, c.teacher); close(); }}
                className={`w-full min-h-[52px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left rounded-xl transition-colors ${
                  !c.available
                    ? 'opacity-45 cursor-not-allowed'
                    : selected
                      ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610]'
                      : 'hover:bg-[#F6F5F1] dark:hover:bg-[#222520]'
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold truncate">{c.teacher}</div>
                  <div className={`text-xs truncate tabular-nums ${selected ? 'opacity-85' : 'text-[#5C5B55] dark:text-[#A6A59D]'}`}>
                    {[infoLine(c.teacher) || 'No group', reason].join(' · ')}
                  </div>
                </div>
                {hint && (
                  <span className={`text-xs font-semibold shrink-0 tabular-nums ${selected ? 'opacity-90' : 'text-[#1B4D3E] dark:text-[#6BB68E]'}`}>
                    {hint}
                  </span>
                )}
                {selected && <Check className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}
          {shown.length === 0 && <div className="p-8 text-center text-sm text-[#7C7A72]">No matching teachers.</div>}
        </div>
      </Sheet>
    );
  };

  const renderAddSheet = () => {
    if (!addOpen) return null;
    const q = addSearch.trim().toLowerCase();
    const list = data.teachers.filter(t => !absent.includes(t) && (!q || t.toLowerCase().includes(q)));
    return (
      <Sheet title="Who is absent?" onClose={() => setAddOpen(false)} closeLabel="Done">
        <SearchBox value={addSearch} onChange={setAddSearch} placeholder="Search teacher..." />
        <div className="flex-1 overflow-y-auto p-2 divide-y divide-[#EFECE5] dark:divide-[#242722]">
          {list.map(t => {
            const n = periodsNeedingCover(data, t, dayIdx).length;
            return (
              <button
                key={t}
                type="button"
                onClick={() => addAbsent(t)}
                className="w-full min-h-[52px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left rounded-xl hover:bg-[#F6F5F1] dark:hover:bg-[#222520]"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">{t}</div>
                  <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] truncate tabular-nums">
                    {infoLine(t) || 'No group'} · {n ? `${n} period${n > 1 ? 's' : ''} today` : 'No periods today'}
                  </div>
                </div>
                {onLeaveAll.includes(t) && (
                  <span className="text-xs font-semibold text-[#92400E] dark:text-[#FBBF24] shrink-0">On leave</span>
                )}
              </button>
            );
          })}
          {list.length === 0 && <div className="p-8 text-center text-sm text-[#7C7A72]">No more teachers to add.</div>}
        </div>
      </Sheet>
    );
  };

  return (
    <div className="space-y-4">
      <div className={`${CARD} p-4 sm:p-5`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight">
              Substitute Board
            </h2>
            <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 tabular-nums">
              {DAY_NAMES[dayIdx] ? `${DAY_NAMES[dayIdx]} · ` : ''}{leaveDate} · {absent.length} absent
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[44px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>
            {showSavePdf && (
              <button
                type="button"
                onClick={handleSavePdf}
                disabled={isSavingPdf}
                className={BTN_SOFT}
                title="Save PDF to Downloads/TimetableGrid"
              >
                {isSavingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                <span>{isSavingPdf ? 'Saving…' : 'PDF'}</span>
              </button>
            )}
            <button type="button" onClick={() => handleExportImage(false)} disabled={isExporting} className={BTN_SOFT}>
              <Download className="w-4 h-4" />
              <span>{isExporting ? '…' : 'PNG'}</span>
            </button>
            <button type="button" onClick={() => handleExportImage(true)} disabled={isExporting} className={BTN_SOFT}>
              <Share2 className="w-4 h-4" />
              <span>Share</span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-4">
            <label className={LABEL}>Absence date</label>
            <input
              type="date"
              value={leaveDate}
              onChange={e => {
                setLeaveDate(e.target.value);
                updateData(prev => ({ ...prev, leaveDate: e.target.value }));
              }}
              className={INPUT}
            />
          </div>

          <div className="md:col-span-8">
            <label className={LABEL}>Absent teachers</label>
            <div className="flex flex-wrap gap-2">
              {absent.map(a => (
                <span
                  key={a}
                  className="inline-flex items-center gap-1.5 bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E] border border-[#C6DDD3] dark:border-[#264234] rounded-xl pl-3 pr-1 min-h-[44px] text-sm font-semibold"
                >
                  <span>{a}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${a}`}
                    onClick={() => {
                      if (doneCount(a) > 0) {
                        setConfirmState({
                          isOpen: true,
                          options: {
                            title: `Remove ${a}?`,
                            message: `Their ${doneCount(a)} saved substitute pick(s) for ${leaveDate} will be cleared.`,
                            danger: true,
                            confirmText: 'Remove'
                          },
                          action: () => removeAbsent(a)
                        });
                      } else {
                        removeAbsent(a);
                      }
                    }}
                    className="min-h-[36px] min-w-[36px] grid place-items-center rounded-lg hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => { setAddSearch(''); setAddOpen(true); }}
                className="min-h-[44px] px-3.5 rounded-xl border border-dashed border-[#1B4D3E] dark:border-[#4E9670] text-[#1B4D3E] dark:text-[#6BB68E] text-sm font-semibold hover:bg-[#E6F0EC]/50 dark:hover:bg-[#192C23]/50 transition-colors"
              >
                + Add teacher
              </button>
            </div>
          </div>
        </div>

        <details className="mt-4 pt-3 border-t border-[#E2DFD7] dark:border-[#2D302A]">
          <summary className="cursor-pointer min-h-[40px] flex items-center text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D]">
            Recommendation rules
          </summary>
          <div className="mt-1 space-y-1">
            <RuleCheck checked={showWorkloadCol} label="Prefer lowest workload" onChange={v => updateData(prev => ({ ...prev, substituteRecommendWorkload: v }))} />
            <RuleCheck checked={showGroupCol} label="Prefer same group & grade" onChange={v => updateData(prev => ({ ...prev, substituteRecommendGroup: v }))} />
            <RuleCheck checked={!!data.substituteIncludeNonTeaching} label="Include non-teaching staff (Principal, Head, etc.)" onChange={v => updateData(prev => ({ ...prev, substituteIncludeNonTeaching: v }))} />
          </div>
        </details>

        {!isDayInWeek && (
          <div className="mt-3 p-3 bg-[#FEF9EB] dark:bg-[#292214] border border-[#FDE68A] dark:border-[#6B4B16] rounded-xl text-xs text-[#92400E] dark:text-[#FBBF24] font-medium">
            This date falls outside the school week. Showing an empty schedule.
          </div>
        )}
      </div>

      {/* Sub-tabs */}
      <div role="tablist" aria-label="Substitute sections" className="grid grid-cols-5 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl border border-[#E2DFD7] dark:border-[#2D302A]">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`min-h-[44px] px-1 rounded-lg text-xs font-semibold transition-colors ${
              tab === t.id
                ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
                : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'assign' && renderAssign()}
      {tab === 'sheet' && renderSheet()}
      {tab === 'load' && renderLoad()}
      {tab === 'leaves' && renderLeaves()}
      {tab === 'details' && renderDetails()}

      {renderPickSheet()}
      {renderAddSheet()}

      <ConfirmModal
        isOpen={confirmState.isOpen}
        options={confirmState.options}
        onConfirm={() => {
          confirmState.action?.();
          setConfirmState(prev => ({ ...prev, isOpen: false }));
        }}
        onCancel={() => setConfirmState(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};

const RuleCheck: React.FC<{ checked: boolean; label: string; onChange: (v: boolean) => void }> = ({ checked, label, onChange }) => (
  <label className="min-h-[40px] flex items-center gap-2.5 text-xs font-medium text-[#1C1D1A] dark:text-[#ECEBE6] cursor-pointer">
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="w-4 h-4 rounded accent-[#1B4D3E]" />
    <span>{label}</span>
  </label>
);

const Sheet: React.FC<{
  title: string;
  subtitle?: string;
  closeLabel?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, subtitle, closeLabel, onClose, children }) => {
  useBackClose(true, onClose);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[105] flex items-end sm:items-center sm:justify-center bg-black/50 backdrop-blur-[2px]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-full sm:max-w-md max-h-[90dvh] sm:max-h-[82dvh] flex flex-col bg-white dark:bg-[#1A1C19] rounded-t-2xl sm:rounded-2xl shadow-2xl border-t sm:border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden pb-safe"
        onClick={e => e.stopPropagation()}
      >
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1 bg-[#D6D3CB] dark:bg-[#3A3E36] rounded-full" />
        </div>
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">{title}</h3>
            {subtitle && <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] truncate">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-3 -mr-2 text-sm font-semibold text-[#1B4D3E] dark:text-[#6BB68E] rounded-xl"
            aria-label="Close"
          >
            {closeLabel || 'Close'}
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
};

const SearchBox: React.FC<{ value: string; onChange: (v: string) => void; placeholder: string }> = ({ value, onChange, placeholder }) => (
  <div className="px-4 py-2.5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
    <div className="relative flex items-center">
      <Search className="w-4 h-4 absolute left-3.5 text-[#7C7A72] pointer-events-none" />
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-h-[44px] pl-10 pr-4 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] focus:outline-hidden focus:ring-2 focus:ring-[#1B4D3E] dark:focus:ring-[#4E9670]"
      />
    </div>
  </div>
);
