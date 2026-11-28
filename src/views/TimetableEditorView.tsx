import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { usePersistentState } from '../hooks/usePersistentState';
import { useTimetable, computeClassSubjectRepeats, SubjectConflictItem } from '../context/TimetableContext';
import { useToast } from '../context/ToastContext';
import { useBackClose } from '../hooks/useBackClose';
import { Slot2, ClassItem, DAY_NAMES } from '../types/timetable';
import { formatPeriodsCompact } from '../utils/periodsDW';
import { MaterialBottomSheet } from '../components/MaterialBottomSheet';
import { ConfirmModal, ConfirmDialogOptions } from '../components/ConfirmModal';
import {
  Zap,
  Grid3X3,
  Layers,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Trash2,
  Check,
  AlertTriangle,
  Copy,
  RotateCcw,
  X,
  Filter
} from 'lucide-react';

interface TimetableEditorViewProps {
  initialJump?: { period?: number; teacher?: string; className?: string };
  onJumpHandled?: () => void;
}

const MODE_HELP: Record<'parallel' | 'rotation' | 'same', string> = {
  parallel: 'Both subjects run simultaneously every day (e.g., Bio Lab & Computer Lab).',
  rotation: '2nd subject replaces the 1st subject on the selected weekdays below.',
  same: 'Same teacher covers both subjects without double-counting load. Leave days unselected to hide days on the timetable.'
};

export const TimetableEditorView: React.FC<TimetableEditorViewProps> = ({ initialJump, onJumpHandled }) => {
  const {
    data,
    updateData,
    computeConflicts,
    computeSubjectConflicts,
    getTeacherTotalPeriods,
    markConflictIntentional,
    removeConflictException,
    markSubjectRepeatIntentional,
    removeSubjectConflictException
  } = useTimetable();
  const toast = useToast();

  const [editorMode, setEditorMode] = usePersistentState<'fast' | 'grid'>('utEditorMode', 'fast');
  const [selectedClassIdx, setSelectedClassIdx] = usePersistentState<number>('utEditorClassIdx', 0);
  const [selectedPeriodIdx, setSelectedPeriodIdx] = usePersistentState<number>('utEditorPeriodIdx', 0);

  // Fast Edit drafts
  const [subjectDraft, setSubjectDraft] = useState<string>('');
  const [teacherDraft, setTeacherDraft] = useState<string>('');
  const [slot2Draft, setSlot2Draft] = useState<Slot2 | null>(null);
  const [show2ndSlot, setShow2ndSlot] = useState<boolean>(false);
  const [isEditingRow, setIsEditingRow] = useState<boolean>(false);
  const [lastDraftSyncKey, setLastDraftSyncKey] = useState<string>('');

  // Grid View filters & quick-edit drawer
  const [highlightTeacher, setHighlightTeacher] = useState<string>('');
  const [showConflictsOnly, setShowConflictsOnly] = useState<boolean>(false);
  const [quickCell, setQuickCell] = useState<{ ci: number; pi: number } | null>(null);
  const [qSubject, setQSubject] = useState<string>('');
  const [qTeacher, setQTeacher] = useState<string>('');
  const [qSlot2, setQSlot2] = useState<Slot2 | null>(null);
  const [qShow2nd, setQShow2nd] = useState<boolean>(false);

  const [pickerConfig, setPickerConfig] = useState<{
    isOpen: boolean;
    title: string;
    options: string[];
    current?: string;
    onSelect: (val: string) => void;
    getOptionMeta?: (val: string) => { label?: string; tone?: 'free' | 'busy' | 'duplicate' | 'muted' } | null;
  }>({
    isOpen: false,
    title: '',
    options: [],
    onSelect: () => {}
  });

  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    options: ConfirmDialogOptions;
    action?: () => void;
  }>({
    isOpen: false,
    options: { message: '' }
  });

  useBackClose(quickCell !== null, () => setQuickCell(null));

  // Guard against stale saved indexes
  useEffect(() => {
    if (selectedClassIdx >= data.classes.length) setSelectedClassIdx(0);
    if (selectedPeriodIdx >= data.periods.length) setSelectedPeriodIdx(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.classes.length, data.periods.length]);

  const conflicts = useMemo(() => computeConflicts(), [computeConflicts]);
  const totalConflictCount = useMemo(
    () => conflicts.reduce((sum, map) => sum + Object.keys(map).length, 0),
    [conflicts]
  );

  const subjectConflicts = useMemo(() => computeSubjectConflicts(), [computeSubjectConflicts]);
  const totalSubjectConflictCount = useMemo(
    () => Object.values(subjectConflicts).reduce((sum, map) => sum + Object.keys(map).length, 0),
    [subjectConflicts]
  );

  const safeClassIdx = data.classes.length > 0
    ? Math.max(0, Math.min(selectedClassIdx, data.classes.length - 1))
    : 0;
  const currentClass = data.classes[safeClassIdx] || data.classes[0];

  const currentClassName = currentClass?.[0] ?? '';
  const currentSubject = currentClass?.[3]?.[selectedPeriodIdx] ?? '';
  const currentTeacher = currentClass?.[4]?.[selectedPeriodIdx] ?? '';
  const currentSlot2JSON = JSON.stringify(currentClass?.[5]?.[selectedPeriodIdx] ?? null);

  // Synchronously sync drafts before DOM commit so stepping with < > or clicking Edit never flashes stale period data or phantom alerts
  const draftSyncKey = currentClass
    ? `${safeClassIdx}|${selectedPeriodIdx}|${currentClassName}|${currentSubject}|${currentTeacher}|${currentSlot2JSON}`
    : '';
  if (currentClass && lastDraftSyncKey !== draftSyncKey) {
    setLastDraftSyncKey(draftSyncKey);
    setSubjectDraft(currentSubject);
    setTeacherDraft(currentTeacher);
    const s2 = JSON.parse(currentSlot2JSON);
    setSlot2Draft(s2 ? { ...s2 } : null);
    setShow2ndSlot(!!s2);
    setIsEditingRow(!!(currentSubject || currentTeacher || s2));
  }

  // Sync quick cell drawer drafts whenever quickCell changes
  const openQuickCell = useCallback((ci: number, pi: number) => {
    const cls = data.classes[ci];
    if (!cls) return;
    setQuickCell({ ci, pi });
    setQSubject(cls[3][pi] || '');
    setQTeacher(cls[4][pi] || '');
    const s2 = cls[5]?.[pi] || null;
    setQSlot2(s2 ? { ...s2, days: [...(s2.days || [])] } : null);
    setQShow2nd(!!s2);
  }, [data.classes]);

  const dataClassesRef = useRef(data.classes);
  dataClassesRef.current = data.classes;

  const editorCardRef = useRef<HTMLDivElement | null>(null);
  const classStripRef = useRef<HTMLDivElement | null>(null);
  const periodStripRef = useRef<HTMLDivElement | null>(null);

  // Horizontally keep the active class chip visible without ever touching vertical page scroll
  useEffect(() => {
    const strip = classStripRef.current;
    if (!strip) return;
    const chip = strip.querySelector<HTMLElement>(`[data-class-idx="${safeClassIdx}"]`);
    if (!chip) return;
    const targetLeft = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2;
    strip.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [safeClassIdx, editorMode]);

  // Horizontally keep the active period chip visible without ever touching vertical page scroll
  useEffect(() => {
    const strip = periodStripRef.current;
    if (!strip) return;
    const chip = strip.querySelector<HTMLElement>(`[data-period-idx="${selectedPeriodIdx}"]`);
    if (!chip) return;
    const targetLeft = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2;
    strip.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [selectedPeriodIdx, editorMode]);

  const selectPeriodAndScrollToEditor = useCallback((pi: number) => {
    // Release focus on the tapped row/pencil button so mobile browsers don't fight the upward scroll
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setSelectedPeriodIdx(pi);
    requestAnimationFrame(() => {
      const el = editorCardRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const headerOffset = 68;
      if (rect.top < headerOffset || rect.top > window.innerHeight * 0.5) {
        const targetY = Math.max(0, window.scrollY + rect.top - headerOffset);
        window.scrollTo({ top: targetY, behavior: 'smooth' });
      }
    });
  }, [setSelectedPeriodIdx]);

  useEffect(() => {
    if (!initialJump || initialJump.period === undefined || (!initialJump.teacher && !initialJump.className)) return;
    const p = initialJump.period;
    const classes = dataClassesRef.current;
    let ci = -1;
    if (initialJump.className) {
      ci = classes.findIndex(c => c[0] === initialJump.className);
    } else if (initialJump.teacher) {
      const t = initialJump.teacher;
      ci = classes.findIndex(c => {
        if (c[4][p] === t) return true;
        const s2 = c[5] ? c[5][p] : null;
        return s2 && s2.teacher === t;
      });
    }
    if (ci >= 0) {
      setSelectedClassIdx(ci);
      setSelectedPeriodIdx(p);
      setEditorMode('fast');
    }
    onJumpHandled?.();
  }, [initialJump, onJumpHandled, setSelectedClassIdx, setSelectedPeriodIdx, setEditorMode]);

  const hasConflict = useCallback((pi: number, teacher: string) => {
    if (!teacher) return false;
    const pConflicts = conflicts[pi];
    return !!pConflicts && !!pConflicts[teacher];
  }, [conflicts]);

  const formatPeriodList = useCallback((periods: number[]) => {
    const labels = periods.map(p => `P${data.periods[p] ?? p + 1}`);
    if (labels.length === 1) return `${labels[0]} (both slots)`;
    if (labels.length === 2) return `${labels[0]} & ${labels[1]}`;
    return `${labels.slice(0, -1).join(', ')} & ${labels[labels.length - 1]}`;
  }, [data.periods]);

  const formatDaySummary = useCallback((days: number[]) => {
    if (!days.length || days.length >= data.daysPerWeek) return 'all days';
    return days.map(d => (DAY_NAMES[d] || '').slice(0, 3)).join(', ');
  }, [data.daysPerWeek]);

  const getSavedCellSubjectRepeats = useCallback((cls: ClassItem, pi: number): Array<{ subject: string; info: SubjectConflictItem }> => {
    const classMap = subjectConflicts[cls[0]];
    if (!classMap) return [];
    const out: Array<{ subject: string; info: SubjectConflictItem }> = [];
    const seen = new Set<string>();
    const s1 = (cls[3]?.[pi] || '').trim();
    if (s1 && classMap[s1] && classMap[s1].periods.includes(pi)) {
      seen.add(s1);
      out.push({ subject: s1, info: classMap[s1] });
    }
    const s2 = cls[5]?.[pi];
    const s2Sub = s2 ? (s2.subject || '').trim() : '';
    if (s2Sub && !seen.has(s2Sub) && classMap[s2Sub] && classMap[s2Sub].periods.includes(pi)) {
      seen.add(s2Sub);
      out.push({ subject: s2Sub, info: classMap[s2Sub] });
    }
    return out;
  }, [subjectConflicts]);

  const getDraftSubjectRepeats = useCallback((
    ci: number,
    pi: number,
    subj: string,
    tea: string,
    include2nd: boolean,
    s2: Slot2 | null
  ): Record<string, SubjectConflictItem> => {
    const cls = data.classes[ci];
    if (!cls) return {};
    const subs = [...cls[3]];
    const teas = [...cls[4]];
    const s2s = cls[5] ? [...cls[5]] : data.periods.map(() => null);
    subs[pi] = subj.trim();
    teas[pi] = tea.trim();

    let finalSlot2: Slot2 | null = null;
    if (include2nd && s2 && s2.subject?.trim()) {
      const mode = s2.mode || 'parallel';
      let days = (s2.days || []).slice();
      if (mode === 'rotation' && days.length === 0) days = [data.daysPerWeek - 1];
      if (mode === 'parallel') days = [];
      const t2 = mode === 'same' ? tea.trim() : (s2.teacher || '').trim();
      finalSlot2 = { subject: s2.subject.trim(), teacher: t2, mode, days };
    }
    s2s[pi] = finalSlot2;

    const tempClass: ClassItem = [cls[0], cls[1], cls[2], subs, teas, s2s];
    return computeClassSubjectRepeats(
      tempClass,
      data.periods.length,
      data.daysPerWeek,
      data.subjectConflictExceptions || []
    );
  }, [data.classes, data.periods, data.daysPerWeek, data.subjectConflictExceptions]);

  // Check if a teacher is busy in another class at period `pi`
  const getTeacherBusyClass = useCallback((pi: number, teacher: string, excludeCi: number): string | null => {
    if (!teacher) return null;
    for (let ci = 0; ci < data.classes.length; ci++) {
      if (ci === excludeCi) continue;
      const c = data.classes[ci];
      if (c[4][pi] === teacher) return c[0];
      const s2 = c[5]?.[pi];
      if (s2 && s2.mode !== 'same' && s2.teacher === teacher) return c[0];
    }
    return null;
  }, [data.classes]);

  // Open teacher picker sorted with FREE teachers first for the active period
  const openSmartTeacherPicker = useCallback((
    title: string,
    pi: number,
    ci: number,
    currentVal: string | undefined,
    onSelect: (teacher: string) => void
  ) => {
    const sorted = [...data.teachers].sort((a, b) => {
      const aBusy = getTeacherBusyClass(pi, a, ci) ? 1 : 0;
      const bBusy = getTeacherBusyClass(pi, b, ci) ? 1 : 0;
      if (aBusy !== bBusy) return aBusy - bBusy;
      const loadDiff = getTeacherTotalPeriods(a) - getTeacherTotalPeriods(b);
      return loadDiff !== 0 ? loadDiff : a.localeCompare(b);
    });

    setPickerConfig({
      isOpen: true,
      title,
      options: sorted,
      current: currentVal,
      onSelect,
      getOptionMeta: (t) => {
        const busyIn = getTeacherBusyClass(pi, t, ci);
        const loadLabel = formatPeriodsCompact(getTeacherTotalPeriods(t), data.daysPerWeek, data.periodsDisplay);
        if (busyIn) {
          return { label: `In ${busyIn} · ${loadLabel}`, tone: 'busy' };
        }
        return { label: `Free · ${loadLabel}`, tone: 'free' };
      }
    });
  }, [data.teachers, data.daysPerWeek, data.periodsDisplay, getTeacherBusyClass, getTeacherTotalPeriods]);

  // Open subject picker showing soft indigo hints for subjects already scheduled in this class
  const openSmartSubjectPicker = useCallback((
    title: string,
    ci: number,
    pi: number,
    currentVal: string | undefined,
    onSelect: (subject: string) => void
  ) => {
    const cls = data.classes[ci];
    const usedPeriodsBySubject: Record<string, number[]> = {};
    if (cls) {
      for (let p = 0; p < data.periods.length; p++) {
        if (p === pi) continue;
        const s1 = (cls[3]?.[p] || '').trim();
        if (s1) {
          if (!usedPeriodsBySubject[s1]) usedPeriodsBySubject[s1] = [];
          if (!usedPeriodsBySubject[s1].includes(p)) usedPeriodsBySubject[s1].push(p);
        }
        const s2Sub = (cls[5]?.[p]?.subject || '').trim();
        if (s2Sub) {
          if (!usedPeriodsBySubject[s2Sub]) usedPeriodsBySubject[s2Sub] = [];
          if (!usedPeriodsBySubject[s2Sub].includes(p)) usedPeriodsBySubject[s2Sub].push(p);
        }
      }
    }

    setPickerConfig({
      isOpen: true,
      title,
      options: data.subjects,
      current: currentVal,
      onSelect,
      getOptionMeta: (subj) => {
        const periods = usedPeriodsBySubject[subj];
        if (periods && periods.length > 0) {
          return {
            label: `In ${periods.map(p => `P${data.periods[p] ?? p + 1}`).join(', ')}`,
            tone: 'duplicate'
          };
        }
        return null;
      }
    });
  }, [data.classes, data.periods, data.subjects]);

  const commitSlotSave = useCallback((
    targetCi: number,
    targetPi: number,
    subj: string,
    tea: string,
    include2nd: boolean,
    s2: Slot2 | null
  ): boolean => {
    if (!subj.trim()) {
      toast.error('Please choose a subject.');
      return false;
    }
    if (!tea.trim()) {
      toast.error('Please choose a teacher.');
      return false;
    }

    let finalSlot2: Slot2 | null = null;
    if (include2nd && s2 && s2.subject) {
      const mode = s2.mode || 'parallel';
      let days = (s2.days || []).slice();
      if (mode === 'rotation' && days.length === 0) days = [data.daysPerWeek - 1];
      if (mode === 'parallel') days = [];
      const t2 = mode === 'same' ? tea.trim() : (s2.teacher || '').trim();
      finalSlot2 = { subject: s2.subject.trim(), teacher: t2, mode, days };
    }

    updateData(prev => {
      if (!prev.classes.length) return prev;
      const safeCi = Math.max(0, Math.min(targetCi, prev.classes.length - 1));
      const nextClasses = [...prev.classes];
      const cls = nextClasses[safeCi];
      if (!cls) return prev;
      const subs = [...cls[3]];
      const teas = [...cls[4]];
      const s2s = cls[5] ? [...cls[5]] : prev.periods.map(() => null);

      subs[targetPi] = subj.trim();
      teas[targetPi] = tea.trim();
      s2s[targetPi] = finalSlot2;

      nextClasses[safeCi] = [cls[0], cls[1], cls[2], subs, teas, s2s] as ClassItem;
      return { ...prev, classes: nextClasses };
    });
    return true;
  }, [data.daysPerWeek, toast, updateData]);

  const commitSlotClear = useCallback((targetCi: number, targetPi: number) => {
    updateData(prev => {
      if (!prev.classes.length) return prev;
      const safeCi = Math.max(0, Math.min(targetCi, prev.classes.length - 1));
      const nextClasses = [...prev.classes];
      const cls = nextClasses[safeCi];
      if (!cls) return prev;
      const subs = [...cls[3]];
      const teas = [...cls[4]];
      const s2s = cls[5] ? [...cls[5]] : prev.periods.map(() => null);

      subs[targetPi] = '';
      teas[targetPi] = '';
      s2s[targetPi] = null;

      nextClasses[safeCi] = [cls[0], cls[1], cls[2], subs, teas, s2s] as ClassItem;
      return { ...prev, classes: nextClasses };
    });
  }, [updateData]);

  const fastDraftSubjectRepeats = useMemo(() => {
    if (!data.classes.length) return {};
    return getDraftSubjectRepeats(safeClassIdx, selectedPeriodIdx, subjectDraft, teacherDraft, show2ndSlot, slot2Draft);
  }, [data.classes.length, getDraftSubjectRepeats, safeClassIdx, selectedPeriodIdx, subjectDraft, teacherDraft, show2ndSlot, slot2Draft]);

  const quickDraftSubjectRepeats = useMemo(() => {
    if (!quickCell || !data.classes.length) return {};
    return getDraftSubjectRepeats(quickCell.ci, quickCell.pi, qSubject, qTeacher, qShow2nd, qSlot2);
  }, [quickCell, data.classes.length, getDraftSubjectRepeats, qSubject, qTeacher, qShow2nd, qSlot2]);

  const visibleGridClasses = useMemo(() => {
    const rows = data.classes.map((cls, ci) => ({ cls, ci }));
    if (!showConflictsOnly) return rows;
    return rows.filter(({ cls }) =>
      data.periods.some((_, pi) => {
        const t1 = cls[4][pi];
        const s2 = cls[5]?.[pi];
        const hasTeacherConf =
          hasConflict(pi, t1) || (s2 && s2.mode !== 'same' && s2.teacher ? hasConflict(pi, s2.teacher) : false);
        if (hasTeacherConf) return true;
        return getSavedCellSubjectRepeats(cls, pi).length > 0;
      })
    );
  }, [data.classes, data.periods, showConflictsOnly, hasConflict, getSavedCellSubjectRepeats]);

  if (!data.classes.length) {
    return (
      <div className="bg-white dark:bg-[#1A1C19] rounded-2xl p-8 sm:p-12 border border-[#E2DFD7] dark:border-[#2D302A] text-center max-w-lg mx-auto my-6">
        <Layers className="w-8 h-8 mx-auto mb-3 text-[#1B4D3E] dark:text-[#6BB68E]" />
        <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6] mb-1.5">No Classes Yet</h3>
        <p className="text-sm text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed">
          Add at least one class in Master Data first to begin assigning subjects and teachers.
        </p>
      </div>
    );
  }

  const handleSaveFastPeriod = () => {
    const ok = commitSlotSave(safeClassIdx, selectedPeriodIdx, subjectDraft, teacherDraft, show2ndSlot, slot2Draft);
    if (!ok) return;

    let nextIdx = -1;
    for (let i = selectedPeriodIdx + 1; i < data.periods.length; i++) {
      if (!currentClass[3][i] && !currentClass[4][i]) {
        nextIdx = i;
        break;
      }
    }
    if (nextIdx < 0) {
      for (let i = 0; i < selectedPeriodIdx; i++) {
        if (!currentClass[3][i] && !currentClass[4][i]) {
          nextIdx = i;
          break;
        }
      }
    }
    if (nextIdx >= 0) {
      setSelectedPeriodIdx(nextIdx);
    }
    toast.success(`Saved ${currentClass[0]} · Period ${data.periods[selectedPeriodIdx]}`);
  };

  const handleClearPeriod = (pi: number) => {
    setConfirmState({
      isOpen: true,
      options: {
        title: `Clear Period ${data.periods[pi]}?`,
        message: `Remove the assigned subject and teacher from ${currentClass[0]} Period ${data.periods[pi]}.`,
        danger: true,
        confirmText: 'Clear'
      },
      action: () => {
        commitSlotClear(safeClassIdx, pi);
        toast.info(`Cleared Period ${data.periods[pi]}`);
      }
    });
  };

  const handleResetTimetable = () => {
    setConfirmState({
      isOpen: true,
      options: {
        title: 'Reset Timetable?',
        message: 'Clears all assigned subjects and teachers across every class. Your teachers, subjects, and classes remain untouched.',
        danger: true,
        confirmText: 'Reset Timetable'
      },
      action: () => {
        updateData(prev => ({
          ...prev,
          classes: prev.classes.map(c => [
            c[0],
            c[1],
            c[2],
            prev.periods.map(() => ''),
            prev.periods.map(() => ''),
            prev.periods.map(() => null)
          ] as ClassItem),
          conflictExceptions: [],
          subjectConflictExceptions: []
        }));
        setSubjectDraft('');
        setTeacherDraft('');
        setSlot2Draft(null);
        setShow2ndSlot(false);
        setSelectedPeriodIdx(0);
        toast.success('Timetable cleared');
      }
    });
  };

  const slot1Conflict = hasConflict(selectedPeriodIdx, teacherDraft);
  const slot2TeacherCheck = show2ndSlot && slot2Draft?.mode !== 'same' ? (slot2Draft?.teacher || '') : '';
  const slot2Conflict = hasConflict(selectedPeriodIdx, slot2TeacherCheck);

  const trimmedSubj1 = subjectDraft.trim();
  const slot1SubjectConflict =
    trimmedSubj1 && fastDraftSubjectRepeats[trimmedSubj1]?.periods.includes(selectedPeriodIdx)
      ? fastDraftSubjectRepeats[trimmedSubj1]
      : null;
  const trimmedSubj2 = show2ndSlot ? (slot2Draft?.subject || '').trim() : '';
  const slot2SubjectConflict =
    trimmedSubj2 &&
    trimmedSubj2 !== trimmedSubj1 &&
    fastDraftSubjectRepeats[trimmedSubj2]?.periods.includes(selectedPeriodIdx)
      ? fastDraftSubjectRepeats[trimmedSubj2]
      : null;
  const slot2SubjectHighlighted = Boolean(
    trimmedSubj2 && fastDraftSubjectRepeats[trimmedSubj2]?.periods.includes(selectedPeriodIdx)
  );

  const quickClass = quickCell ? data.classes[quickCell.ci] : null;
  const qConflict1 = quickCell ? hasConflict(quickCell.pi, qTeacher) : false;
  const qTeacher2 = qShow2nd && qSlot2?.mode !== 'same' ? (qSlot2?.teacher || '') : '';
  const qConflict2 = quickCell ? hasConflict(quickCell.pi, qTeacher2) : false;

  const qSubj1Trim = qSubject.trim();
  const qSubjectConflict1 =
    quickCell && qSubj1Trim && quickDraftSubjectRepeats[qSubj1Trim]?.periods.includes(quickCell.pi)
      ? quickDraftSubjectRepeats[qSubj1Trim]
      : null;
  const qSubj2Trim = qShow2nd ? (qSlot2?.subject || '').trim() : '';
  const qSubjectConflict2 =
    quickCell &&
    qSubj2Trim &&
    qSubj2Trim !== qSubj1Trim &&
    quickDraftSubjectRepeats[qSubj2Trim]?.periods.includes(quickCell.pi)
      ? quickDraftSubjectRepeats[qSubj2Trim]
      : null;
  const qSubject2Highlighted = Boolean(
    quickCell && qSubj2Trim && quickDraftSubjectRepeats[qSubj2Trim]?.periods.includes(quickCell.pi)
  );

  const totalExceptionsCount =
    (data.conflictExceptions || []).length + (data.subjectConflictExceptions || []).length;
  const totalIssuesCount = totalConflictCount + totalSubjectConflictCount;

  return (
    <div className="space-y-4">
      {/* Allowed Exceptions strip (deliberate teacher overlaps + intentional subject repeats) */}
      {totalExceptionsCount > 0 && (
        <div className="bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] rounded-2xl px-4 py-3">
          <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#5C5B55] dark:text-[#A6A59D] mb-2">
            Allowed Exceptions · <span className="tabular-nums">{totalExceptionsCount}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {(data.conflictExceptions || []).map((ex, ei) => (
              <div
                key={`t-${ei}`}
                className="inline-flex items-center gap-2 pl-3 pr-1 py-1 bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-xs text-[#1C1D1A] dark:text-[#ECEBE6]"
              >
                <span className="tabular-nums">
                  P{data.periods[ex.period]} · <strong>{ex.teacher}</strong> ({ex.classes.join(' + ')})
                </span>
                <button
                  type="button"
                  onClick={() => removeConflictException(ei)}
                  aria-label="Remove deliberate overlap"
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[#7C7A72] hover:text-[#991B1B] dark:hover:text-[#F87171]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {(data.subjectConflictExceptions || []).map((ex, ei) => (
              <div
                key={`s-${ei}`}
                className="inline-flex items-center gap-2 pl-3 pr-1 py-1 bg-[#EEF2FF] dark:bg-[#1B2038] border border-[#C7D2FE] dark:border-[#373F6B] rounded-xl text-xs text-[#3730A3] dark:text-[#A5B4FC]"
              >
                <span className="tabular-nums">
                  {ex.className} · <strong>{ex.subject}</strong> ({formatPeriodList(ex.periods)})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    removeSubjectConflictException(ei);
                    toast.info('Removed subject repeat exception');
                  }}
                  aria-label="Remove allowed subject repeat"
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[#4F46E5] dark:text-[#818CF8] hover:text-[#991B1B] dark:hover:text-[#F87171]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mode Switcher Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] sm:w-[320px]">
          <button
            type="button"
            onClick={() => setEditorMode('fast')}
            className={`min-h-[44px] px-3 flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${
              editorMode === 'fast'
                ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
                : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span>Fast Edit</span>
          </button>

          <button
            type="button"
            onClick={() => setEditorMode('grid')}
            className={`min-h-[44px] px-3 flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${
              editorMode === 'grid'
                ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
                : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
            }`}
          >
            <Grid3X3 className="w-4 h-4" />
            <span>Full Grid</span>
          </button>
        </div>

        {/* Summary metadata (unboxed tabular text) */}
        <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>{data.classes.length} classes</span>
          <span>·</span>
          <span>{data.periods.length} periods</span>
          <span>·</span>
          {totalIssuesCount === 0 ? (
            <span className="text-[#1B4D3E] dark:text-[#6BB68E] font-semibold">No conflicts</span>
          ) : (
            <>
              {totalConflictCount > 0 && (
                <span className="font-bold text-[#991B1B] dark:text-[#F87171]">
                  {totalConflictCount} conflict{totalConflictCount > 1 ? 's' : ''}
                </span>
              )}
              {totalConflictCount > 0 && totalSubjectConflictCount > 0 && <span>·</span>}
              {totalSubjectConflictCount > 0 && (
                <span className="font-bold text-[#3730A3] dark:text-[#A5B4FC]">
                  {totalSubjectConflictCount} repeated subject{totalSubjectConflictCount > 1 ? 's' : ''}
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {editorMode === 'fast' ? (
        <div className="space-y-4">
          {/* Class Selector Strip with Prev/Next Stepping */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedClassIdx(Math.max(0, safeClassIdx - 1))}
              disabled={safeClassIdx === 0}
              aria-label="Previous class"
              className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-xl bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-30 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div ref={classStripRef} className="relative flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {data.classes.map((c, i) => {
                const filled = c[3].filter(Boolean).length;
                const isActive = safeClassIdx === i;
                return (
                  <button
                    key={`${i}-${c[0]}`}
                    data-class-idx={i}
                    type="button"
                    onClick={() => setSelectedClassIdx(i)}
                    className={`min-h-[44px] px-3.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors flex items-center gap-2 border ${
                      isActive
                        ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] border-transparent'
                        : 'bg-white dark:bg-[#1A1C19] text-[#1C1D1A] dark:text-[#ECEBE6] border-[#E2DFD7] dark:border-[#2D302A] hover:bg-[#EFECE5] dark:hover:bg-[#222520]'
                    }`}
                  >
                    <span>{c[0]}</span>
                    <span className={`text-[11px] font-mono tabular-nums ${isActive ? 'opacity-80' : 'text-[#7C7A72] dark:text-[#82817A]'}`}>
                      {filled}/{data.periods.length}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setSelectedClassIdx(Math.min(data.classes.length - 1, safeClassIdx + 1))}
              disabled={safeClassIdx >= data.classes.length - 1}
              aria-label="Next class"
              className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-xl bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A] text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-30 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* 2-Column Split on Desktop (Editor left 7 cols, Periods Overview right 5 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* LEFT: Period Editor Card */}
            <div
              ref={editorCardRef}
              className="lg:col-span-7 scroll-mt-[68px] bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-5 border border-[#E2DFD7] dark:border-[#2D302A] space-y-4"
            >
              {/* Editor Header + Prev/Next Period Stepper */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] truncate">
                    {currentClass[0]}
                    {currentClass[1] && <span className="text-[#7C7A72] dark:text-[#82817A] font-normal"> · Incharge: {currentClass[1]}</span>}
                  </div>
                  <h2 className="text-lg font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tabular-nums mt-0.5">
                    Period {data.periods[selectedPeriodIdx]}
                    {data.periodTimes[selectedPeriodIdx]?.start && (
                      <span className="text-xs font-mono font-medium text-[#7C7A72] dark:text-[#82817A] ml-2">
                        {data.periodTimes[selectedPeriodIdx].start} – {data.periodTimes[selectedPeriodIdx].end}
                      </span>
                    )}
                  </h2>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedPeriodIdx(Math.max(0, selectedPeriodIdx - 1))}
                    disabled={selectedPeriodIdx === 0}
                    aria-label="Previous period"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] hover:bg-[#EFECE5] dark:hover:bg-[#2C3029] disabled:opacity-30 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPeriodIdx(Math.min(data.periods.length - 1, selectedPeriodIdx + 1))}
                    disabled={selectedPeriodIdx >= data.periods.length - 1}
                    aria-label="Next period"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] hover:bg-[#EFECE5] dark:hover:bg-[#2C3029] disabled:opacity-30 transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Compact Period Progress Strip (P1..Pn) */}
              <div ref={periodStripRef} className="relative flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {data.periods.map((p, pi) => {
                  const sub = currentClass[3][pi];
                  const tea = currentClass[4][pi];
                  const s2 = currentClass[5]?.[pi];
                  const conflict = hasConflict(pi, tea) || (s2 && s2.mode !== 'same' && s2.teacher ? hasConflict(pi, s2.teacher) : false);
                  const subjectRepeat = getSavedCellSubjectRepeats(currentClass, pi).length > 0;
                  const active = selectedPeriodIdx === pi;
                  const filled = Boolean(sub || tea);

                  return (
                    <button
                      key={p}
                      data-period-idx={pi}
                      type="button"
                      onClick={() => setSelectedPeriodIdx(pi)}
                      className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-xs font-bold tabular-nums transition-colors border shrink-0 flex flex-col items-center justify-center ${
                        active
                          ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] border-transparent'
                          : conflict
                            ? 'bg-[#FDF2F2] dark:bg-[#2A1818] text-[#991B1B] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#5C2323]'
                            : subjectRepeat
                              ? 'bg-[#EEF2FF] dark:bg-[#1B2038] text-[#3730A3] dark:text-[#A5B4FC] border-[#C7D2FE] dark:border-[#373F6B]'
                              : filled
                                ? 'bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E] border-[#C6DDD3] dark:border-[#264234]'
                                : 'bg-[#F6F5F1] dark:bg-[#222520] text-[#7C7A72] dark:text-[#82817A] border-[#E2DFD7] dark:border-[#2D302A]'
                      }`}
                    >
                      <span>P{p}</span>
                      <span className="text-[10px] font-normal leading-none mt-0.5">
                        {conflict ? '!' : subjectRepeat ? '×2' : filled ? '✓' : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 1st Slot Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1.5">
                    1st Subject *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      openSmartSubjectPicker(
                        `Choose Subject · ${currentClass[0]}`,
                        safeClassIdx,
                        selectedPeriodIdx,
                        subjectDraft,
                        (v) => setSubjectDraft(v)
                      )
                    }
                    className={`w-full min-h-[48px] px-3.5 border rounded-xl text-sm text-left flex items-center justify-between gap-2 transition-colors ${
                      slot1SubjectConflict
                        ? 'bg-[#EEF2FF] dark:bg-[#1B2038] border-[#6366F1] dark:border-[#818CF8] text-[#3730A3] dark:text-[#A5B4FC]'
                        : 'bg-[#F6F5F1] dark:bg-[#111210] border-[#E2DFD7] dark:border-[#2D302A] hover:border-[#1B4D3E] dark:hover:border-[#4E9670]'
                    }`}
                  >
                    <span className={subjectDraft ? 'font-semibold truncate' : 'text-[#7C7A72]'}>
                      {subjectDraft || 'Choose subject'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#7C7A72] shrink-0" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1.5">
                    1st Teacher * <span className="font-normal text-[#7C7A72]">(free staff first)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      openSmartTeacherPicker(
                        `Choose Teacher · Period ${data.periods[selectedPeriodIdx]}`,
                        selectedPeriodIdx,
                        safeClassIdx,
                        teacherDraft,
                        (t) => setTeacherDraft(t)
                      )
                    }
                    className={`w-full min-h-[48px] px-3.5 border rounded-xl text-sm text-left flex items-center justify-between gap-2 transition-colors ${
                      slot1Conflict
                        ? 'bg-[#FDF2F2] dark:bg-[#2A1818] border-[#DC2626] text-[#991B1B] dark:text-[#FCA5A5]'
                        : 'bg-[#F6F5F1] dark:bg-[#111210] border-[#E2DFD7] dark:border-[#2D302A] hover:border-[#1B4D3E] dark:hover:border-[#4E9670]'
                    }`}
                  >
                    <span className={teacherDraft ? 'font-semibold truncate' : 'text-[#7C7A72]'}>
                      {teacherDraft || 'Choose teacher'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#7C7A72] shrink-0" />
                  </button>
                </div>
              </div>

              {/* Conflict Alerts (1st & 2nd Slot) */}
              {slot1Conflict && (
                <div className="p-3 bg-[#FDF2F2] dark:bg-[#2A1818] border border-[#FECACA] dark:border-[#5C2323] rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                  <span className="font-medium flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      <strong>{teacherDraft}</strong> is double-booked in Period {data.periods[selectedPeriodIdx]}.
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const cnames = conflicts[selectedPeriodIdx][teacherDraft]?.classes || [];
                      const cdays = conflicts[selectedPeriodIdx][teacherDraft]?.days || [];
                      markConflictIntentional(selectedPeriodIdx, teacherDraft, cnames, cdays);
                      toast.info('Marked overlap as intentional');
                    }}
                    className="min-h-[36px] px-3 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] text-white dark:text-[#0B1610] rounded-lg font-semibold shrink-0 transition-colors"
                  >
                    Allow Overlap
                  </button>
                </div>
              )}

              {slot2Conflict && slot2TeacherCheck && (
                <div className="p-3 bg-[#FDF2F2] dark:bg-[#2A1818] border border-[#FECACA] dark:border-[#5C2323] rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                  <span className="font-medium flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      2nd teacher <strong>{slot2TeacherCheck}</strong> is double-booked in Period {data.periods[selectedPeriodIdx]}.
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const cnames = conflicts[selectedPeriodIdx][slot2TeacherCheck]?.classes || [];
                      const cdays = conflicts[selectedPeriodIdx][slot2TeacherCheck]?.days || [];
                      markConflictIntentional(selectedPeriodIdx, slot2TeacherCheck, cnames, cdays);
                      toast.info('Marked 2nd-slot overlap as intentional');
                    }}
                    className="min-h-[36px] px-3 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] text-white dark:text-[#0B1610] rounded-lg font-semibold shrink-0 transition-colors"
                  >
                    Allow Overlap
                  </button>
                </div>
              )}

              {/* Duplicate Subject Alerts (Soft Blue / Indigo) */}
              {slot1SubjectConflict && trimmedSubj1 && (
                <div className="p-3 bg-[#EEF2FF] dark:bg-[#1B2038] border border-[#C7D2FE] dark:border-[#373F6B] rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-[#3730A3] dark:text-[#A5B4FC]">
                  <span className="font-medium flex items-center gap-2">
                    <Copy className="w-4 h-4 shrink-0" />
                    <span className="tabular-nums">
                      <strong>{trimmedSubj1}</strong> is repeated in {currentClass[0]} ({formatPeriodList(slot1SubjectConflict.periods)} · {formatDaySummary(slot1SubjectConflict.days)}).
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      markSubjectRepeatIntentional(
                        currentClass[0],
                        trimmedSubj1,
                        slot1SubjectConflict.periods,
                        slot1SubjectConflict.days
                      );
                      toast.info('Allowed repeated subject for this class');
                    }}
                    className="min-h-[40px] px-3 bg-[#3730A3] hover:bg-[#312E81] dark:bg-[#818CF8] dark:hover:bg-[#A5B4FC] text-white dark:text-[#0F1226] rounded-lg font-semibold shrink-0 transition-colors"
                  >
                    Allow Repeat
                  </button>
                </div>
              )}

              {slot2SubjectConflict && trimmedSubj2 && (
                <div className="p-3 bg-[#EEF2FF] dark:bg-[#1B2038] border border-[#C7D2FE] dark:border-[#373F6B] rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-[#3730A3] dark:text-[#A5B4FC]">
                  <span className="font-medium flex items-center gap-2">
                    <Copy className="w-4 h-4 shrink-0" />
                    <span className="tabular-nums">
                      2nd subject <strong>{trimmedSubj2}</strong> is repeated in {currentClass[0]} ({formatPeriodList(slot2SubjectConflict.periods)} · {formatDaySummary(slot2SubjectConflict.days)}).
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      markSubjectRepeatIntentional(
                        currentClass[0],
                        trimmedSubj2,
                        slot2SubjectConflict.periods,
                        slot2SubjectConflict.days
                      );
                      toast.info('Allowed repeated 2nd subject for this class');
                    }}
                    className="min-h-[40px] px-3 bg-[#3730A3] hover:bg-[#312E81] dark:bg-[#818CF8] dark:hover:bg-[#A5B4FC] text-white dark:text-[#0F1226] rounded-lg font-semibold shrink-0 transition-colors"
                  >
                    Allow Repeat
                  </button>
                </div>
              )}

              {/* 2nd Subject Section (flat hairline divider, no nested card) */}
              <div className="pt-3 border-t border-[#E2DFD7] dark:border-[#2D302A]">
                {!show2ndSlot ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShow2ndSlot(true);
                      if (!slot2Draft) {
                        setSlot2Draft({ subject: '', teacher: '', mode: 'parallel', days: [] });
                      }
                    }}
                    className="min-h-[44px] px-1 text-sm font-semibold text-[#1B4D3E] dark:text-[#6BB68E] hover:underline flex items-center gap-2"
                  >
                    <Layers className="w-4 h-4" />
                    <span>Add 2nd Subject (parallel, rotation, or combined)</span>
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#5C5B55] dark:text-[#A6A59D] flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-[#1B4D3E] dark:text-[#6BB68E]" /> 2nd Subject Slot
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShow2ndSlot(false);
                          setSlot2Draft(null);
                        }}
                        className="min-h-[44px] px-2 text-xs font-semibold text-[#991B1B] dark:text-[#F87171] hover:underline"
                      >
                        Remove
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl text-xs font-semibold">
                      {(['parallel', 'rotation', 'same'] as const).map(mode => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            if (mode === 'parallel') {
                              setSlot2Draft(prev => ({ subject: prev?.subject || '', teacher: prev?.teacher || '', mode: 'parallel', days: [] }));
                            } else if (mode === 'rotation') {
                              setSlot2Draft(prev => ({
                                subject: prev?.subject || '',
                                teacher: prev?.teacher || '',
                                mode: 'rotation',
                                days: prev?.days?.length ? prev.days : [data.daysPerWeek - 1]
                              }));
                            } else {
                              setSlot2Draft(prev => ({
                                subject: prev?.subject || '',
                                teacher: teacherDraft,
                                mode: 'same',
                                days: prev?.mode === 'same' ? (prev.days || []) : []
                              }));
                            }
                          }}
                          className={`min-h-[40px] rounded-lg transition-colors ${
                            slot2Draft?.mode === mode
                              ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
                              : 'text-[#5C5B55] dark:text-[#A6A59D]'
                          }`}
                        >
                          {mode === 'parallel' ? 'Parallel' : mode === 'rotation' ? 'Rotation' : 'Same Teacher'}
                        </button>
                      ))}
                    </div>

                    {slot2Draft?.mode && (
                      <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed">
                        {MODE_HELP[slot2Draft.mode]}
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1.5">
                          2nd Subject
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            openSmartSubjectPicker(
                              `Select 2nd Subject · ${currentClass[0]}`,
                              safeClassIdx,
                              selectedPeriodIdx,
                              slot2Draft?.subject,
                              (v) =>
                                setSlot2Draft(prev => ({
                                  subject: v,
                                  teacher: prev?.teacher || '',
                                  mode: prev?.mode || 'parallel',
                                  days: prev?.days || []
                                }))
                            )
                          }
                          className={`w-full min-h-[48px] px-3.5 border rounded-xl text-sm text-left flex items-center justify-between gap-2 transition-colors ${
                            slot2SubjectHighlighted
                              ? 'bg-[#EEF2FF] dark:bg-[#1B2038] border-[#6366F1] dark:border-[#818CF8] text-[#3730A3] dark:text-[#A5B4FC]'
                              : 'bg-[#F6F5F1] dark:bg-[#111210] border-[#E2DFD7] dark:border-[#2D302A]'
                          }`}
                        >
                          <span className={slot2Draft?.subject ? 'font-semibold truncate' : 'text-[#7C7A72]'}>
                            {slot2Draft?.subject || 'Choose 2nd subject'}
                          </span>
                          <ChevronDown className="w-4 h-4 text-[#7C7A72] shrink-0" />
                        </button>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1.5">
                          2nd Teacher
                        </label>
                        {slot2Draft?.mode === 'same' ? (
                          <div className="w-full min-h-[48px] px-3.5 bg-[#EFECE5] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm font-medium text-[#5C5B55] dark:text-[#A6A59D] flex items-center">
                            {teacherDraft || 'Same as 1st teacher'}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openSmartTeacherPicker(
                                `Select 2nd Teacher · Period ${data.periods[selectedPeriodIdx]}`,
                                selectedPeriodIdx,
                                safeClassIdx,
                                slot2Draft?.teacher,
                                (t) =>
                                  setSlot2Draft(prev => ({
                                    subject: prev?.subject || '',
                                    teacher: t,
                                    mode: prev?.mode || 'parallel',
                                    days: prev?.days || []
                                  }))
                              )
                            }
                            className={`w-full min-h-[48px] px-3.5 border rounded-xl text-sm text-left flex items-center justify-between gap-2 ${
                              slot2Conflict
                                ? 'bg-[#FDF2F2] dark:bg-[#2A1818] border-[#DC2626] text-[#991B1B] dark:text-[#FCA5A5]'
                                : 'bg-[#F6F5F1] dark:bg-[#111210] border-[#E2DFD7] dark:border-[#2D302A]'
                            }`}
                          >
                            <span className={slot2Draft?.teacher ? 'font-semibold truncate' : 'text-[#7C7A72]'}>
                              {slot2Draft?.teacher || 'Choose 2nd teacher'}
                            </span>
                            <ChevronDown className="w-4 h-4 text-[#7C7A72] shrink-0" />
                          </button>
                        )}
                      </div>
                    </div>

                    {(slot2Draft?.mode === 'rotation' || slot2Draft?.mode === 'same') && (
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D]">
                            {slot2Draft.mode === 'rotation'
                              ? 'Active days for 2nd subject:'
                              : 'Days for 2nd subject (optional):'}
                          </span>
                          {slot2Draft.mode === 'same' && (slot2Draft.days || []).length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSlot2Draft(prev => ({ ...prev!, days: [] }))}
                              className="text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] hover:underline px-1"
                            >
                              Clear days
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {DAY_NAMES.slice(0, data.daysPerWeek).map((dayName, dIdx) => {
                            const isDayOn = (slot2Draft.days || []).includes(dIdx);
                            return (
                              <button
                                key={dayName}
                                type="button"
                                onClick={() => {
                                  const cur = slot2Draft.days || [];
                                  const next = isDayOn
                                    ? cur.filter(x => x !== dIdx)
                                    : [...cur, dIdx].sort((a, b) => a - b);
                                  if (slot2Draft.mode === 'rotation' && next.length === 0) return;
                                  setSlot2Draft(prev => ({ ...prev!, days: next }));
                                }}
                                className={`min-h-[44px] min-w-[48px] px-3 rounded-xl text-xs font-semibold transition-colors border ${
                                  isDayOn
                                    ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] border-transparent'
                                    : 'bg-[#F6F5F1] dark:bg-[#222520] text-[#5C5B55] dark:text-[#A6A59D] border-[#E2DFD7] dark:border-[#2D302A]'
                                }`}
                              >
                                {dayName.slice(0, 3)}
                              </button>
                            );
                          })}
                        </div>
                        {slot2Draft.mode === 'same' && (slot2Draft.days || []).length === 0 && (
                          <p className="text-[11px] text-[#7C7A72] dark:text-[#82817A] mt-1.5 leading-relaxed">
                            No days selected — days won&apos;t show on the timetable (teacher decides when to teach the 2nd subject).
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleSaveFastPeriod}
                  className="flex-1 min-h-[48px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>{isEditingRow ? 'Update Period' : 'Save & Next Empty'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubjectDraft('');
                    setTeacherDraft('');
                    setSlot2Draft(null);
                    setShow2ndSlot(false);
                  }}
                  className="min-h-[48px] min-w-[48px] px-3 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2C3029] border border-[#E2DFD7] dark:border-[#2D302A] text-[#5C5B55] dark:text-[#A6A59D] rounded-xl transition-colors flex items-center justify-center"
                  title="Clear draft inputs"
                  aria-label="Clear draft inputs"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* RIGHT: Live Periods Overview for Current Class */}
            <div className="lg:col-span-5 bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden lg:sticky lg:top-[68px]">
              <div className="px-4 py-3.5 border-b border-[#E2DFD7] dark:border-[#2D302A] flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-[#5C5B55] dark:text-[#A6A59D]">
                  {currentClass[0]} Schedule
                </h3>
                <span className="text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums font-medium">
                  {currentClass[3].filter(Boolean).length} / {data.periods.length} assigned
                </span>
              </div>

              <div className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
                {data.periods.map((p, pi) => {
                  const sub = currentClass[3][pi];
                  const tea = currentClass[4][pi];
                  const s2 = currentClass[5]?.[pi] || null;
                  const isConflict = hasConflict(pi, tea) || (s2 && s2.mode !== 'same' && s2.teacher ? hasConflict(pi, s2.teacher) : false);
                  const cellRepeats = getSavedCellSubjectRepeats(currentClass, pi);
                  const isSubjectRepeat = cellRepeats.length > 0;
                  const isSelected = selectedPeriodIdx === pi;

                  return (
                    <div
                      key={p}
                      onClick={() => selectPeriodAndScrollToEditor(pi)}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#E6F0EC]/70 dark:bg-[#192C23]/80'
                          : isConflict
                            ? 'bg-[#FDF2F2]/70 dark:bg-[#2A1818]/60'
                            : isSubjectRepeat
                              ? 'bg-[#EEF2FF]/75 dark:bg-[#1B2038]/70'
                              : 'hover:bg-[#F6F5F1] dark:hover:bg-[#222520]/60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-lg font-mono font-bold text-xs tabular-nums flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610]'
                              : isConflict
                                ? 'bg-[#991B1B] text-white'
                                : isSubjectRepeat
                                  ? 'bg-[#3730A3] dark:bg-[#818CF8] text-white dark:text-[#0F1226]'
                                  : 'bg-[#F6F5F1] dark:bg-[#222520] text-[#5C5B55] dark:text-[#A6A59D]'
                          }`}
                        >
                          P{p}
                        </span>

                        <div className="min-w-0">
                          {sub || tea ? (
                            <>
                              <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
                                {s2 && s2.mode === 'same' ? (
                                  <span>
                                    {sub}/{s2.subject}
                                    {s2.days && s2.days.length > 0 ? ` (${s2.days.map(d => (DAY_NAMES[d] || '').slice(0, 3)).join(', ')})` : ''}
                                    {tea ? ` · ${tea}` : ''}
                                  </span>
                                ) : (
                                  <>
                                    <span>{sub || '—'}</span>
                                    {tea && <span className="font-normal text-[#5C5B55] dark:text-[#A6A59D]"> · {tea}</span>}
                                  </>
                                )}
                              </div>
                              {s2 && (s2.subject || s2.teacher) && s2.mode !== 'same' && (
                                <div className="text-xs text-[#1B4D3E] dark:text-[#6BB68E] truncate mt-0.5">
                                  + {s2.subject}
                                  {s2.teacher && ` · ${s2.teacher}`}
                                  {s2.mode === 'rotation' && s2.days?.length
                                    ? ` (${s2.days.map(d => (DAY_NAMES[d] || '').slice(0, 3)).join(', ')})`
                                    : ''}
                                </div>
                              )}
                              {isConflict && (
                                <div className="text-[11px] font-bold text-[#991B1B] dark:text-[#F87171] mt-0.5">
                                  Conflict · double-booked
                                </div>
                              )}
                              {isSubjectRepeat && cellRepeats.map(rep => (
                                <div
                                  key={rep.subject}
                                  className="text-[11px] font-bold text-[#3730A3] dark:text-[#A5B4FC] mt-0.5 tabular-nums"
                                >
                                  Repeated {rep.subject} · {formatPeriodList(rep.info.periods)}
                                </div>
                              ))}
                            </>
                          ) : (
                            <span className="text-xs text-[#7C7A72] dark:text-[#82817A]">Unassigned</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0" onClick={e => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => selectPeriodAndScrollToEditor(pi)}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#1B4D3E] dark:text-[#6BB68E] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] rounded-xl transition-colors"
                          title="Edit period"
                          aria-label={`Edit Period ${p}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {(sub || tea) && (
                          <button
                            type="button"
                            onClick={() => handleClearPeriod(pi)}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#991B1B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1818] rounded-xl transition-colors"
                            title="Clear period"
                            aria-label={`Clear Period ${p}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* FULL GRID VIEW (Upgraded with frozen headers, teacher highlight filter, conflict filter, and portaled quick-edit drawer) */
        <div className="space-y-3">
          {/* Grid Filter Toolbar */}
          <div className="bg-white dark:bg-[#1A1C19] rounded-2xl p-3 border border-[#E2DFD7] dark:border-[#2D302A] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setPickerConfig({
                    isOpen: true,
                    title: 'Highlight Teacher in Grid',
                    options: ['(All teachers)', ...data.teachers],
                    current: highlightTeacher || '(All teachers)',
                    getOptionMeta: (val) =>
                      val === '(All teachers)'
                        ? null
                        : {
                            label: formatPeriodsCompact(getTeacherTotalPeriods(val), data.daysPerWeek, data.periodsDisplay),
                            tone: 'muted'
                          },
                    onSelect: (v) => setHighlightTeacher(v === '(All teachers)' ? '' : v)
                  })
                }
                className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                  highlightTeacher
                    ? 'bg-[#E6F0EC] dark:bg-[#192C23] border-[#1B4D3E] dark:border-[#4E9670] text-[#1B4D3E] dark:text-[#6BB68E]'
                    : 'bg-[#F6F5F1] dark:bg-[#222520] border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6]'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>{highlightTeacher ? `Teacher: ${highlightTeacher}` : 'Highlight teacher'}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-60" />
              </button>

              {highlightTeacher && (
                <button
                  type="button"
                  onClick={() => setHighlightTeacher('')}
                  aria-label="Clear teacher highlight"
                  className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520]"
                >
                  Clear
                </button>
              )}

              {totalIssuesCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowConflictsOnly(v => !v)}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors tabular-nums ${
                    showConflictsOnly
                      ? totalConflictCount > 0
                        ? 'bg-[#991B1B] text-white border-transparent'
                        : 'bg-[#3730A3] dark:bg-[#818CF8] text-white dark:text-[#0F1226] border-transparent'
                      : totalConflictCount > 0
                        ? 'bg-[#FDF2F2] dark:bg-[#2A1818] border-[#FECACA] dark:border-[#5C2323] text-[#991B1B] dark:text-[#FCA5A5]'
                        : 'bg-[#EEF2FF] dark:bg-[#1B2038] border-[#C7D2FE] dark:border-[#373F6B] text-[#3730A3] dark:text-[#A5B4FC]'
                  }`}
                >
                  {totalConflictCount > 0 ? <AlertTriangle className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>
                    {totalConflictCount > 0 && totalSubjectConflictCount > 0
                      ? `Issues only (${totalIssuesCount})`
                      : totalConflictCount > 0
                        ? `Conflicts only (${totalConflictCount})`
                        : `Repeats only (${totalSubjectConflictCount})`}
                  </span>
                </button>
              )}
            </div>

            <span className="text-xs text-[#7C7A72] dark:text-[#82817A] px-1">
              Tap any cell to quick-edit
            </span>
          </div>

          {/* Sticky Matrix Table */}
          <div className="relative z-0 isolate bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden">
            <div className="overflow-auto max-h-[68vh]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#EFECE5] dark:bg-[#222520]">
                    <th className="py-3 px-3.5 font-bold text-[#1C1D1A] dark:text-[#ECEBE6] sticky top-0 left-0 z-30 bg-[#EFECE5] dark:bg-[#222520] border-b border-r border-[#E2DFD7] dark:border-[#2D302A] min-w-[116px]">
                      Class
                    </th>
                    {data.periods.map((p, i) => (
                      <th
                        key={p}
                        className={`py-2.5 px-3 font-bold text-[#1C1D1A] dark:text-[#ECEBE6] text-center min-w-[132px] sticky top-0 z-20 bg-[#EFECE5] dark:bg-[#222520] border-b border-[#E2DFD7] dark:border-[#2D302A] tabular-nums ${
                          data.breakAfter === p ? 'border-r-2 border-r-[#1B4D3E]/40 dark:border-r-[#4E9670]/40' : 'border-r border-r-[#E2DFD7]/60 dark:border-r-[#2D302A]/60'
                        }`}
                      >
                        <div>Period {p}</div>
                        {data.periodTimes[i]?.start && (
                          <div className="text-[10px] font-mono text-[#7C7A72] dark:text-[#82817A] font-normal">
                            {data.periodTimes[i].start}
                          </div>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
                  {visibleGridClasses.map(({ cls, ci }) => (
                    <tr key={cls[0]}>
                      <th className="py-3 px-3.5 font-bold text-[#1C1D1A] dark:text-[#ECEBE6] sticky left-0 z-10 bg-white dark:bg-[#1A1C19] border-r border-[#E2DFD7] dark:border-[#2D302A] align-middle">
                        <div className="truncate">{cls[0]}</div>
                        {cls[1] && (
                          <div className="text-[10px] text-[#7C7A72] dark:text-[#82817A] font-normal truncate">
                            {cls[1]}
                          </div>
                        )}
                      </th>
                      {data.periods.map((p, pi) => {
                        const sub = cls[3][pi];
                        const tea = cls[4][pi];
                        const s2 = cls[5]?.[pi] || null;
                        const isConflict =
                          hasConflict(pi, tea) ||
                          (s2 && s2.mode !== 'same' && s2.teacher ? hasConflict(pi, s2.teacher) : false);
                        const isSubjectRepeat = getSavedCellSubjectRepeats(cls, pi).length > 0;
                        const matchesHighlight = highlightTeacher
                          ? tea === highlightTeacher || (s2?.teacher === highlightTeacher)
                          : false;
                        const isDimmed = Boolean(highlightTeacher) && !matchesHighlight;
                        const isQuickOpen = quickCell?.ci === ci && quickCell?.pi === pi;

                        return (
                          <td
                            key={p}
                            onClick={() => openQuickCell(ci, pi)}
                            className={`py-2.5 px-2.5 text-center cursor-pointer transition-colors align-middle ${
                              data.breakAfter === p
                                ? 'border-r-2 border-r-[#1B4D3E]/40 dark:border-r-[#4E9670]/40'
                                : 'border-r border-r-[#EFECE5] dark:border-r-[#242722]'
                            } ${
                              isQuickOpen
                                ? 'bg-[#E6F0EC] dark:bg-[#192C23] ring-2 ring-inset ring-[#1B4D3E] dark:ring-[#4E9670]'
                                : isConflict
                                  ? 'bg-[#FDF2F2] dark:bg-[#2A1818] text-[#991B1B] dark:text-[#FCA5A5]'
                                  : isSubjectRepeat
                                    ? 'bg-[#EEF2FF] dark:bg-[#1B2038]'
                                    : matchesHighlight
                                      ? 'bg-[#E6F0EC] dark:bg-[#192C23]'
                                      : sub || tea
                                        ? 'hover:bg-[#F6F5F1] dark:hover:bg-[#222520]'
                                        : 'bg-[#FAF9F6] dark:bg-[#151714] hover:bg-[#EFECE5] dark:hover:bg-[#222520]'
                            } ${isDimmed ? 'opacity-35' : ''}`}
                          >
                            {sub || tea ? (
                              <div className="space-y-0.5">
                                {s2 && s2.mode === 'same' ? (
                                  <>
                                    <div className="font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] leading-tight">
                                      {sub}/{s2.subject}
                                      {s2.days && s2.days.length > 0 ? ` (${s2.days.map(d => (DAY_NAMES[d] || '').slice(0, 3)).join(', ')})` : ''}
                                    </div>
                                    {tea && (
                                      <div className="text-[11px] text-[#5C5B55] dark:text-[#A6A59D] leading-tight">
                                        {tea}
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <div className="font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] leading-tight">
                                      {sub || '—'}
                                    </div>
                                    <div className="text-[11px] text-[#5C5B55] dark:text-[#A6A59D] leading-tight">
                                      {tea || '—'}
                                    </div>
                                    {s2 && (
                                      <div className="text-[10px] text-[#1B4D3E] dark:text-[#6BB68E] font-semibold leading-tight">
                                        + {s2.subject}
                                        {s2.teacher ? ` · ${s2.teacher}` : ''}
                                      </div>
                                    )}
                                  </>
                                )}
                                {(isConflict || isSubjectRepeat) && (
                                  <div className="flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                                    {isConflict && (
                                      <span className="text-[#991B1B] dark:text-[#F87171]">Conflict</span>
                                    )}
                                    {isConflict && isSubjectRepeat && (
                                      <span className="text-[#7C7A72]">·</span>
                                    )}
                                    {isSubjectRepeat && (
                                      <span className="text-[#3730A3] dark:text-[#A5B4FC]">Repeat</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[#C7C3B8] dark:text-[#3A3E36] text-sm font-medium">+</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Reset Timetable Strip */}
      <div className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-5 border border-[#E2DFD7] dark:border-[#2D302A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
            Start a New Timetable
          </h4>
          <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
            Clears assigned periods across all classes while keeping teachers, subjects, and classes intact.
          </p>
        </div>
        <button
          type="button"
          onClick={handleResetTimetable}
          className="min-h-[44px] px-4 rounded-xl border border-[#FECACA] dark:border-[#5C2323] bg-[#FDF2F2] dark:bg-[#2A1818] hover:bg-[#FEE2E2] dark:hover:bg-[#3A1E1E] text-[#991B1B] dark:text-[#FCA5A5] text-xs font-semibold shrink-0 transition-colors flex items-center justify-center gap-2"
        >
          <Trash2 className="w-4 h-4" />
          <span>Reset Timetable</span>
        </button>
      </div>

      {/* Portaled Quick Cell Edit Drawer for Full Grid View */}
      {typeof document !== 'undefined' && quickCell && quickClass &&
        createPortal(
          <div
            className="fixed inset-0 z-[95] flex items-end sm:items-stretch sm:justify-end bg-black/45 backdrop-blur-[2px]"
            onClick={() => setQuickCell(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Quick edit ${quickClass[0]} Period ${data.periods[quickCell.pi]}`}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-full sm:max-w-md max-h-[90dvh] sm:max-h-full flex flex-col bg-white dark:bg-[#1A1C19] rounded-t-2xl sm:rounded-none sm:border-l border-t sm:border-t-0 border-[#E2DFD7] dark:border-[#2D302A] shadow-2xl overflow-hidden pb-safe"
            >
              {/* Drawer Header with Prev/Next Period Stepping */}
              <div className="px-5 py-3.5 border-b border-[#E2DFD7] dark:border-[#2D302A] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] truncate">
                    {quickClass[0]}
                  </div>
                  <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tabular-nums">
                    Period {data.periods[quickCell.pi]}
                    {data.periodTimes[quickCell.pi]?.start && (
                      <span className="text-xs font-mono font-normal text-[#7C7A72] ml-2">
                        {data.periodTimes[quickCell.pi].start}
                      </span>
                    )}
                  </h3>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openQuickCell(quickCell.ci, Math.max(0, quickCell.pi - 1))}
                    disabled={quickCell.pi === 0}
                    aria-label="Previous period"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] disabled:opacity-30"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openQuickCell(quickCell.ci, Math.min(data.periods.length - 1, quickCell.pi + 1))}
                    disabled={quickCell.pi >= data.periods.length - 1}
                    aria-label="Next period"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] disabled:opacity-30"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickCell(null)}
                    aria-label="Close quick edit"
                    className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520]"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Drawer Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1.5">
                    Subject *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      openSmartSubjectPicker(
                        `Choose Subject · ${quickClass[0]}`,
                        quickCell.ci,
                        quickCell.pi,
                        qSubject,
                        (v) => setQSubject(v)
                      )
                    }
                    className={`w-full min-h-[48px] px-3.5 border rounded-xl text-sm text-left flex items-center justify-between transition-colors ${
                      qSubjectConflict1
                        ? 'bg-[#EEF2FF] dark:bg-[#1B2038] border-[#6366F1] dark:border-[#818CF8] text-[#3730A3] dark:text-[#A5B4FC]'
                        : 'bg-[#F6F5F1] dark:bg-[#111210] border-[#E2DFD7] dark:border-[#2D302A]'
                    }`}
                  >
                    <span className={qSubject ? 'font-semibold truncate' : 'text-[#7C7A72]'}>
                      {qSubject || 'Choose subject'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#7C7A72]" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1.5">
                    Teacher * <span className="font-normal text-[#7C7A72]">(free first)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      openSmartTeacherPicker(
                        `Choose Teacher · Period ${data.periods[quickCell.pi]}`,
                        quickCell.pi,
                        quickCell.ci,
                        qTeacher,
                        (t) => setQTeacher(t)
                      )
                    }
                    className={`w-full min-h-[48px] px-3.5 border rounded-xl text-sm text-left flex items-center justify-between ${
                      qConflict1
                        ? 'bg-[#FDF2F2] dark:bg-[#2A1818] border-[#DC2626] text-[#991B1B] dark:text-[#FCA5A5]'
                        : 'bg-[#F6F5F1] dark:bg-[#111210] border-[#E2DFD7] dark:border-[#2D302A]'
                    }`}
                  >
                    <span className={qTeacher ? 'font-semibold' : 'text-[#7C7A72]'}>
                      {qTeacher || 'Choose teacher'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#7C7A72]" />
                  </button>
                </div>

                {(qConflict1 || qConflict2) && (
                  <div className="p-3 bg-[#FDF2F2] dark:bg-[#2A1818] border border-[#FECACA] dark:border-[#5C2323] rounded-xl text-xs text-[#991B1B] dark:text-[#FCA5A5] space-y-2">
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Teacher conflict in Period {data.periods[quickCell.pi]}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {qConflict1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const cnames = conflicts[quickCell.pi][qTeacher]?.classes || [];
                            const cdays = conflicts[quickCell.pi][qTeacher]?.days || [];
                            markConflictIntentional(quickCell.pi, qTeacher, cnames, cdays);
                            toast.info('Marked overlap as intentional');
                          }}
                          className="min-h-[40px] px-3 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] text-white dark:text-[#0B1610] rounded-lg font-semibold"
                        >
                          Allow overlap · {qTeacher}
                        </button>
                      )}
                      {qConflict2 && qTeacher2 && qTeacher2 !== qTeacher && (
                        <button
                          type="button"
                          onClick={() => {
                            const cnames = conflicts[quickCell.pi][qTeacher2]?.classes || [];
                            const cdays = conflicts[quickCell.pi][qTeacher2]?.days || [];
                            markConflictIntentional(quickCell.pi, qTeacher2, cnames, cdays);
                            toast.info('Marked 2nd-slot overlap as intentional');
                          }}
                          className="min-h-[40px] px-3 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] text-white dark:text-[#0B1610] rounded-lg font-semibold"
                        >
                          Allow overlap · {qTeacher2}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {qSubjectConflict1 && qSubj1Trim && (
                  <div className="p-3 bg-[#EEF2FF] dark:bg-[#1B2038] border border-[#C7D2FE] dark:border-[#373F6B] rounded-xl text-xs text-[#3730A3] dark:text-[#A5B4FC] space-y-2">
                    <div className="flex items-center gap-2 font-medium">
                      <Copy className="w-4 h-4 shrink-0" />
                      <span className="tabular-nums">
                        <strong>{qSubj1Trim}</strong> is repeated in {quickClass[0]} ({formatPeriodList(qSubjectConflict1.periods)} · {formatDaySummary(qSubjectConflict1.days)}).
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        markSubjectRepeatIntentional(
                          quickClass[0],
                          qSubj1Trim,
                          qSubjectConflict1.periods,
                          qSubjectConflict1.days
                        );
                        toast.info('Allowed repeated subject for this class');
                      }}
                      className="min-h-[40px] px-3 bg-[#3730A3] hover:bg-[#312E81] dark:bg-[#818CF8] dark:hover:bg-[#A5B4FC] text-white dark:text-[#0F1226] rounded-lg font-semibold"
                    >
                      Allow Repeat
                    </button>
                  </div>
                )}

                {qSubjectConflict2 && qSubj2Trim && (
                  <div className="p-3 bg-[#EEF2FF] dark:bg-[#1B2038] border border-[#C7D2FE] dark:border-[#373F6B] rounded-xl text-xs text-[#3730A3] dark:text-[#A5B4FC] space-y-2">
                    <div className="flex items-center gap-2 font-medium">
                      <Copy className="w-4 h-4 shrink-0" />
                      <span className="tabular-nums">
                        2nd subject <strong>{qSubj2Trim}</strong> is repeated in {quickClass[0]} ({formatPeriodList(qSubjectConflict2.periods)} · {formatDaySummary(qSubjectConflict2.days)}).
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        markSubjectRepeatIntentional(
                          quickClass[0],
                          qSubj2Trim,
                          qSubjectConflict2.periods,
                          qSubjectConflict2.days
                        );
                        toast.info('Allowed repeated 2nd subject for this class');
                      }}
                      className="min-h-[40px] px-3 bg-[#3730A3] hover:bg-[#312E81] dark:bg-[#818CF8] dark:hover:bg-[#A5B4FC] text-white dark:text-[#0F1226] rounded-lg font-semibold"
                    >
                      Allow Repeat
                    </button>
                  </div>
                )}

                {/* Quick 2nd Slot toggle */}
                <div className="pt-3 border-t border-[#E2DFD7] dark:border-[#2D302A]">
                  {!qShow2nd ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQShow2nd(true);
                        if (!qSlot2) setQSlot2({ subject: '', teacher: '', mode: 'parallel', days: [] });
                      }}
                      className="min-h-[44px] text-sm font-semibold text-[#1B4D3E] dark:text-[#6BB68E] hover:underline flex items-center gap-2"
                    >
                      <Layers className="w-4 h-4" />
                      <span>Add 2nd Subject</span>
                    </button>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#5C5B55] dark:text-[#A6A59D]">
                          2nd Subject
                        </span>
                        <button
                          type="button"
                          onClick={() => { setQShow2nd(false); setQSlot2(null); }}
                          className="min-h-[36px] px-2 text-xs font-semibold text-[#991B1B] dark:text-[#F87171]"
                        >
                          Remove
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl text-xs font-semibold">
                        {(['parallel', 'rotation', 'same'] as const).map(mode => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() =>
                              setQSlot2(prev => ({
                                subject: prev?.subject || '',
                                teacher: mode === 'same' ? qTeacher : (prev?.teacher || ''),
                                mode,
                                days:
                                  mode === 'parallel'
                                    ? []
                                    : mode === 'same'
                                      ? (prev?.mode === 'same' ? (prev.days || []) : [])
                                      : (prev?.days?.length ? prev.days : [data.daysPerWeek - 1])
                              }))
                            }
                            className={`min-h-[38px] rounded-lg ${
                              qSlot2?.mode === mode
                                ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
                                : 'text-[#5C5B55] dark:text-[#A6A59D]'
                            }`}
                          >
                            {mode === 'parallel' ? 'Parallel' : mode === 'rotation' ? 'Rotation' : 'Same'}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          openSmartSubjectPicker(
                            `Choose 2nd Subject · ${quickClass[0]}`,
                            quickCell.ci,
                            quickCell.pi,
                            qSlot2?.subject,
                            (v) =>
                              setQSlot2(prev => ({
                                subject: v,
                                teacher: prev?.teacher || '',
                                mode: prev?.mode || 'parallel',
                                days: prev?.days || []
                              }))
                          )
                        }
                        className={`w-full min-h-[44px] px-3.5 border rounded-xl text-sm text-left flex items-center justify-between transition-colors ${
                          qSubject2Highlighted
                            ? 'bg-[#EEF2FF] dark:bg-[#1B2038] border-[#6366F1] dark:border-[#818CF8] text-[#3730A3] dark:text-[#A5B4FC]'
                            : 'bg-[#F6F5F1] dark:bg-[#111210] border-[#E2DFD7] dark:border-[#2D302A]'
                        }`}
                      >
                        <span className={qSlot2?.subject ? 'font-semibold truncate' : 'text-[#7C7A72]'}>
                          {qSlot2?.subject || 'Choose 2nd subject'}
                        </span>
                        <ChevronDown className="w-4 h-4 text-[#7C7A72]" />
                      </button>

                      {qSlot2?.mode !== 'same' && (
                        <button
                          type="button"
                          onClick={() =>
                            openSmartTeacherPicker(
                              `Choose 2nd Teacher · Period ${data.periods[quickCell.pi]}`,
                              quickCell.pi,
                              quickCell.ci,
                              qSlot2?.teacher,
                              (t) =>
                                setQSlot2(prev => ({
                                  subject: prev?.subject || '',
                                  teacher: t,
                                  mode: prev?.mode || 'parallel',
                                  days: prev?.days || []
                                }))
                            )
                          }
                          className="w-full min-h-[44px] px-3.5 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-left flex items-center justify-between"
                        >
                          <span className={qSlot2?.teacher ? 'font-semibold text-[#1C1D1A] dark:text-[#ECEBE6]' : 'text-[#7C7A72]'}>
                            {qSlot2?.teacher || 'Choose 2nd teacher'}
                          </span>
                          <ChevronDown className="w-4 h-4 text-[#7C7A72]" />
                        </button>
                      )}

                      {(qSlot2?.mode === 'rotation' || qSlot2?.mode === 'same') && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D]">
                              {qSlot2.mode === 'rotation' ? 'Active days:' : 'Days (optional):'}
                            </span>
                            {qSlot2.mode === 'same' && (qSlot2.days || []).length > 0 && (
                              <button
                                type="button"
                                onClick={() => setQSlot2(prev => ({ ...prev!, days: [] }))}
                                className="text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] hover:underline px-1"
                              >
                                Clear days
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {DAY_NAMES.slice(0, data.daysPerWeek).map((dayName, dIdx) => {
                              const on = (qSlot2.days || []).includes(dIdx);
                              return (
                                <button
                                  key={dayName}
                                  type="button"
                                  onClick={() => {
                                    const cur = qSlot2.days || [];
                                    const next = on ? cur.filter(x => x !== dIdx) : [...cur, dIdx].sort((a, b) => a - b);
                                    if (qSlot2.mode === 'rotation' && !next.length) return;
                                    setQSlot2(prev => ({ ...prev!, days: next }));
                                  }}
                                  className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold border ${
                                    on
                                      ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] border-transparent'
                                      : 'bg-[#F6F5F1] dark:bg-[#222520] text-[#5C5B55] dark:text-[#A6A59D] border-[#E2DFD7] dark:border-[#2D302A]'
                                  }`}
                                >
                                  {dayName.slice(0, 3)}
                                </button>
                              );
                            })}
                          </div>
                          {qSlot2.mode === 'same' && (qSlot2.days || []).length === 0 && (
                            <p className="text-[11px] text-[#7C7A72] dark:text-[#82817A] leading-relaxed">
                              No days selected — days won&apos;t show on the timetable.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Drawer Footer */}
              <div className="p-4 border-t border-[#E2DFD7] dark:border-[#2D302A] space-y-2">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const ok = commitSlotSave(quickCell.ci, quickCell.pi, qSubject, qTeacher, qShow2nd, qSlot2);
                      if (ok) {
                        toast.success(`Saved ${quickClass[0]} · P${data.periods[quickCell.pi]}`);
                        setQuickCell(null);
                      }
                    }}
                    className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Check className="w-4 h-4" />
                    <span>Save Cell</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitSlotClear(quickCell.ci, quickCell.pi);
                      toast.info(`Cleared ${quickClass[0]} · P${data.periods[quickCell.pi]}`);
                      setQuickCell(null);
                    }}
                    className="min-h-[46px] px-3.5 rounded-xl bg-[#FDF2F2] dark:bg-[#2A1818] border border-[#FECACA] dark:border-[#5C2323] text-[#991B1B] dark:text-[#FCA5A5] text-sm font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Clear</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedClassIdx(quickCell.ci);
                    setSelectedPeriodIdx(quickCell.pi);
                    setQuickCell(null);
                    setEditorMode('fast');
                  }}
                  className="w-full min-h-[44px] text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1B4D3E] dark:hover:text-[#6BB68E]"
                >
                  Open in Fast Edit instead
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <MaterialBottomSheet
        isOpen={pickerConfig.isOpen}
        onClose={() => setPickerConfig(prev => ({ ...prev, isOpen: false }))}
        title={pickerConfig.title}
        options={pickerConfig.options}
        currentValue={pickerConfig.current}
        onSelect={pickerConfig.onSelect}
        getOptionMeta={pickerConfig.getOptionMeta}
      />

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