import React, { useState, useRef, useMemo } from 'react';
import { usePersistentState } from '../hooks/usePersistentState';
import { useTimetable } from '../context/TimetableContext';
import { useToast } from '../context/ToastContext';
import { QUAL_LIST, RANK_LIST, DESIG_LIST } from '../types/timetable';
import { MaterialBottomSheet } from '../components/MaterialBottomSheet';
import { ConfirmModal, ConfirmDialogOptions } from '../components/ConfirmModal';
import {
  Users,
  BookOpen,
  School,
  Plus,
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Check
} from 'lucide-react';

export const MasterDataView: React.FC = () => {
  const {
    data,
    updateData,
    cascadeTeacherRename,
    cascadeSubjectRename,
    cascadeClassRename
  } = useTimetable();
  const toast = useToast();

  const [activeTab, setActiveTab] = usePersistentState<'teacher' | 'subject' | 'class'>('utMasterTab', 'teacher');
  const [editingIdx, setEditingIdx] = useState<number>(-1);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const nameInputRef = useRef<HTMLInputElement>(null);
  const formCardRef = useRef<HTMLDivElement | null>(null);

  // Form states
  const [nameInput, setNameInput] = useState('');
  const [qualInput, setQualInput] = useState('');
  const [rankInput, setRankInput] = useState('');
  const [desigInput, setDesigInput] = useState('');
  const [inchargeInput, setInchargeInput] = useState('');
  const [sectionInput, setSectionInput] = useState('');

  // BottomSheet Picker states
  const [pickerConfig, setPickerConfig] = useState<{
    isOpen: boolean;
    title: string;
    options: string[];
    current?: string;
    onSelect: (val: string) => void;
  }>({
    isOpen: false,
    title: '',
    options: [],
    onSelect: () => {}
  });

  // Confirm modal state
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    options: ConfirmDialogOptions;
    action?: (val?: string) => void;
  }>({
    isOpen: false,
    options: { message: '' }
  });

  const totalCount =
    activeTab === 'teacher'
      ? data.teachers.length
      : activeTab === 'subject'
        ? data.subjects.length
        : data.classes.length;

  const resetForm = () => {
    setEditingIdx(-1);
    setNameInput('');
    setQualInput('');
    setRankInput('');
    setDesigInput('');
    setInchargeInput('');
    setSectionInput('');
  };

  const loadRecordIntoForm = (idx: number, preserveKeyboard = false) => {
    setEditingIdx(idx);
    if (activeTab === 'teacher') {
      const t = data.teachers[idx];
      if (!t) return;
      const info = data.teacherInfo[t] || { qual: '', rank: '', desig: '' };
      setNameInput(t);
      setQualInput(info.qual);
      setRankInput(info.rank);
      setDesigInput(info.desig);
    } else if (activeTab === 'subject') {
      const s = data.subjects[idx];
      if (!s) return;
      setNameInput(s);
    } else {
      const c = data.classes[idx];
      if (!c) return;
      setNameInput(c[0]);
      setInchargeInput(c[1]);
      setSectionInput(c[2]);
    }
    if (preserveKeyboard) {
      // Keep focus and mobile keyboard continuously open without scrolling/flickering
      requestAnimationFrame(() => {
        nameInputRef.current?.focus({ preventScroll: true });
      });
    }
  };

  const handleEdit = (idx: number) => {
    const isTypingName = document.activeElement === nameInputRef.current;
    if (!isTypingName && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    loadRecordIntoForm(idx, isTypingName);
    requestAnimationFrame(() => {
      const el = formCardRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const headerOffset = 68;
      if (rect.top < headerOffset || rect.top > window.innerHeight * 0.5) {
        const targetY = Math.max(0, window.scrollY + rect.top - headerOffset);
        window.scrollTo({ top: targetY, behavior: 'smooth' });
      }
    });
  };

  const saveCurrentRecord = (): boolean => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      toast.error('Please enter a name.');
      return false;
    }

    const lower = trimmed.toLowerCase();

    if (activeTab === 'teacher') {
      if (editingIdx >= 0) {
        const oldName = data.teachers[editingIdx];
        if (!oldName) return false;
        if (oldName.toLowerCase() !== lower && data.teachers.some(t => t.toLowerCase() === lower)) {
          toast.error(`A teacher named "${trimmed}" already exists.`);
          return false;
        }
        const nextInfo = { qual: qualInput, rank: rankInput, desig: desigInput };
        if (oldName !== trimmed) {
          // Single atomic history entry for rename + metadata
          cascadeTeacherRename(oldName, trimmed, nextInfo);
        } else {
          updateData(prev => ({
            ...prev,
            teacherInfo: { ...prev.teacherInfo, [trimmed]: nextInfo }
          }));
        }
        toast.success(`Updated ${trimmed}`);
      } else {
        if (data.teachers.some(t => t.toLowerCase() === lower)) {
          toast.error(`A teacher named "${trimmed}" already exists.`);
          return false;
        }
        updateData(prev => ({
          ...prev,
          teachers: [...prev.teachers, trimmed],
          teacherInfo: {
            ...prev.teacherInfo,
            [trimmed]: { qual: qualInput, rank: rankInput, desig: desigInput }
          }
        }));
        toast.success(`Added ${trimmed}`);
      }
    } else if (activeTab === 'subject') {
      if (editingIdx >= 0) {
        const oldName = data.subjects[editingIdx];
        if (!oldName) return false;
        if (oldName.toLowerCase() !== lower && data.subjects.some(s => s.toLowerCase() === lower)) {
          toast.error(`A subject named "${trimmed}" already exists.`);
          return false;
        }
        if (oldName !== trimmed) {
          cascadeSubjectRename(oldName, trimmed);
        }
        toast.success(`Updated ${trimmed}`);
      } else {
        if (data.subjects.some(s => s.toLowerCase() === lower)) {
          toast.error(`A subject named "${trimmed}" already exists.`);
          return false;
        }
        updateData(prev => ({
          ...prev,
          subjects: [...prev.subjects, trimmed]
        }));
        toast.success(`Added ${trimmed}`);
      }
    } else {
      if (editingIdx >= 0) {
        const oldName = data.classes[editingIdx]?.[0];
        if (!oldName) return false;
        if (oldName.toLowerCase() !== lower && data.classes.some((c, j) => j !== editingIdx && c[0].toLowerCase() === lower)) {
          toast.error(`A class named "${trimmed}" already exists.`);
          return false;
        }
        if (oldName !== trimmed) {
          // Single atomic history entry for class rename + incharge/section
          cascadeClassRename(oldName, trimmed, { incharge: inchargeInput, section: sectionInput });
        } else {
          updateData(prev => {
            const next = [...prev.classes];
            const current = next[editingIdx];
            if (!current) return prev;
            next[editingIdx] = [trimmed, inchargeInput, sectionInput, current[3], current[4], current[5]];
            return { ...prev, classes: next };
          });
        }
        toast.success(`Updated ${trimmed}`);
      } else {
        if (data.classes.some(c => c[0].toLowerCase() === lower)) {
          toast.error(`A class named "${trimmed}" already exists.`);
          return false;
        }
        updateData(prev => ({
          ...prev,
          classes: [
            ...prev.classes,
            [
              trimmed,
              inchargeInput,
              sectionInput,
              prev.periods.map(() => ''),
              prev.periods.map(() => ''),
              prev.periods.map(() => null)
            ]
          ]
        }));
        toast.success(`Added ${trimmed}`);
      }
    }
    return true;
  };

  const handleSave = () => {
    if (saveCurrentRecord()) {
      resetForm();
    }
  };

  // Step to Prev/Next record while keeping mobile keyboard open and scroll position stable
  const handleStepRecord = (delta: number, saveBeforeStep = false) => {
    if (editingIdx < 0) return;
    const nextIdx = editingIdx + delta;
    if (nextIdx < 0 || nextIdx >= totalCount) return;

    if (saveBeforeStep) {
      if (!saveCurrentRecord()) return;
    }

    const keepFocus = document.activeElement === nameInputRef.current;
    loadRecordIntoForm(nextIdx, keepFocus);
  };

  const handleRemove = (idx: number) => {
    if (activeTab === 'teacher') {
      const name = data.teachers[idx];
      setConfirmState({
        isOpen: true,
        options: {
          title: `Remove ${name}?`,
          message: `This will remove ${name} from all assigned periods and substitute boards.`,
          danger: true,
          confirmText: 'Remove'
        },
        action: () => {
          updateData(prev => {
            const nextTeachers = prev.teachers.filter((_, i) => i !== idx);
            const nextClasses = prev.classes.map(c => {
              const incharge = c[1] === name ? '' : c[1];
              const teachers = c[4].map(t => (t === name ? '' : t));
              const slot2s = (c[5] || []).map(s => (s && s.teacher === name ? { ...s, teacher: '' } : s));
              return [c[0], incharge, c[2], c[3], teachers, slot2s] as typeof c;
            });
            const nextInfo = { ...prev.teacherInfo };
            delete nextInfo[name];

            const nextLeaves: Record<string, string[]> = {};
            Object.keys(prev.teacherLeaves || {}).forEach(d => {
              const filtered = (prev.teacherLeaves[d] || []).filter(t => t !== name);
              if (filtered.length) nextLeaves[d] = filtered;
            });

            const nextLongLeaves = (prev.longLeaves || []).filter(ll => ll.teacher !== name);
            const nextExceptions = (prev.conflictExceptions || []).filter(ex => ex.teacher !== name);

            const nextBoards: typeof prev.substituteBoards = {};
            Object.keys(prev.substituteBoards || {}).forEach(d => {
              const b = prev.substituteBoards[d];
              const assigned: Record<string, Record<string, string>> = {};
              Object.keys(b.assigned || {}).forEach(a => {
                if (a === name) return;
                const per: Record<string, string> = {};
                Object.entries(b.assigned[a]).forEach(([pi, t]) => { if (t !== name) per[pi] = t; });
                if (Object.keys(per).length) assigned[a] = per;
              });
              const absent = b.absent.filter(t => t !== name);
              if (absent.length || Object.keys(assigned).length) nextBoards[d] = { absent, assigned };
            });

            try {
              if (localStorage.getItem('utAbsentTeacher') === name) {
                localStorage.removeItem('utAbsentTeacher');
              }
            } catch {}

            return {
              ...prev,
              teachers: nextTeachers,
              classes: nextClasses,
              teacherInfo: nextInfo,
              teacherLeaves: nextLeaves,
              longLeaves: nextLongLeaves,
              substituteBoards: nextBoards,
              conflictExceptions: nextExceptions
            };
          });
          resetForm();
          toast.info(`Removed ${name}`);
        }
      });
    } else if (activeTab === 'subject') {
      const name = data.subjects[idx];
      setConfirmState({
        isOpen: true,
        options: {
          title: `Remove ${name}?`,
          message: `This clears ${name} from every timetable slot where it is scheduled.`,
          danger: true,
          confirmText: 'Remove'
        },
        action: () => {
          updateData(prev => {
            const nextSubs = prev.subjects.filter((_, i) => i !== idx);
            const nextClasses = prev.classes.map(c => {
              const subs = c[3].map(s => (s === name ? '' : s));
              const slot2s = (c[5] || []).map(s => (s && s.subject === name ? { ...s, subject: '' } : s));
              return [c[0], c[1], c[2], subs, c[4], slot2s] as typeof c;
            });
            return { ...prev, subjects: nextSubs, classes: nextClasses };
          });
          resetForm();
          toast.info(`Removed ${name}`);
        }
      });
    } else {
      const name = data.classes[idx][0];
      setConfirmState({
        isOpen: true,
        options: {
          title: `Remove ${name}?`,
          message: `Permanently deletes ${name} and its period schedule.`,
          danger: true,
          confirmText: 'Remove'
        },
        action: () => {
          updateData(prev => {
            const nextClasses = prev.classes.filter((_, i) => i !== idx);
            const nextExceptions = (prev.conflictExceptions || [])
              .map(ex => ({
                ...ex,
                classes: ex.classes.filter(c => c !== name)
              }))
              .filter(ex => ex.classes.length > 0);
            return { ...prev, classes: nextClasses, conflictExceptions: nextExceptions };
          });
          resetForm();
          toast.info(`Removed ${name}`);
        }
      });
    }
  };

  const handleMove = (idx: number, delta: number) => {
    const targetIdx = idx + delta;
    if (activeTab === 'teacher') {
      if (targetIdx < 0 || targetIdx >= data.teachers.length) return;
      updateData(prev => {
        const next = [...prev.teachers];
        [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
        return { ...prev, teachers: next };
      });
    } else if (activeTab === 'subject') {
      if (targetIdx < 0 || targetIdx >= data.subjects.length) return;
      updateData(prev => {
        const next = [...prev.subjects];
        [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
        return { ...prev, subjects: next };
      });
    } else {
      if (targetIdx < 0 || targetIdx >= data.classes.length) return;
      updateData(prev => {
        const next = [...prev.classes];
        [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
        return { ...prev, classes: next };
      });
    }
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredTeachers = useMemo(() => {
    return data.teachers
      .map((t, idx) => ({ t, idx }))
      .filter(({ t }) => {
        if (!q) return true;
        const info = data.teacherInfo[t];
        return (
          t.toLowerCase().includes(q) ||
          (info?.qual || '').toLowerCase().includes(q) ||
          (info?.rank || '').toLowerCase().includes(q) ||
          (info?.desig || '').toLowerCase().includes(q)
        );
      });
  }, [data.teachers, data.teacherInfo, q]);

  const filteredSubjects = useMemo(() => {
    return data.subjects
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => !q || s.toLowerCase().includes(q));
  }, [data.subjects, q]);

  const filteredClasses = useMemo(() => {
    return data.classes
      .map((c, idx) => ({ c, idx }))
      .filter(({ c }) => !q || c[0].toLowerCase().includes(q) || c[1].toLowerCase().includes(q) || c[2].toLowerCase().includes(q));
  }, [data.classes, q]);

  return (
    <div className="space-y-4">
      {/* Tab Selector */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl border border-[#E2DFD7] dark:border-[#2D302A]">
        <button
          type="button"
          onClick={() => { setActiveTab('teacher'); resetForm(); setSearchQuery(''); }}
          className={`min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
            activeTab === 'teacher'
              ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
              : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
          }`}
        >
          <Users className="w-4 h-4 shrink-0" />
          <span>Teachers</span>
          <span className="font-mono text-xs tabular-nums opacity-75">{data.teachers.length}</span>
        </button>

        <button
          type="button"
          onClick={() => { setActiveTab('subject'); resetForm(); setSearchQuery(''); }}
          className={`min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
            activeTab === 'subject'
              ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
              : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span>Subjects</span>
          <span className="font-mono text-xs tabular-nums opacity-75">{data.subjects.length}</span>
        </button>

        <button
          type="button"
          onClick={() => { setActiveTab('class'); resetForm(); setSearchQuery(''); }}
          className={`min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
            activeTab === 'class'
              ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
              : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
          }`}
        >
          <School className="w-4 h-4 shrink-0" />
          <span>Classes</span>
          <span className="font-mono text-xs tabular-nums opacity-75">{data.classes.length}</span>
        </button>
      </div>

      {/* Desktop 2-column layout: Sticky Form (5 cols) + Searchable List (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Form Card */}
        <div
          ref={formCardRef}
          className="lg:col-span-5 scroll-mt-[68px] bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-5 border border-[#E2DFD7] dark:border-[#2D302A] lg:sticky lg:top-[68px]"
        >
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              {editingIdx >= 0
                ? `Edit ${activeTab === 'teacher' ? 'Teacher' : activeTab === 'subject' ? 'Subject' : 'Class'}`
                : `Add ${activeTab === 'teacher' ? 'Teacher' : activeTab === 'subject' ? 'Subject' : 'Class'}`}
            </h3>

            {/* Prev / Next Record Stepper (preserves scroll & mobile keyboard) */}
            {editingIdx >= 0 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleStepRecord(-1, false)}
                  disabled={editingIdx <= 0}
                  aria-label="Previous record"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] disabled:opacity-30 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono font-semibold text-[#5C5B55] dark:text-[#A6A59D] tabular-nums px-1.5">
                  {editingIdx + 1}/{totalCount}
                </span>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleStepRecord(1, false)}
                  disabled={editingIdx >= totalCount - 1}
                  aria-label="Next record"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] disabled:opacity-30 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1">
                Name *
              </label>
              <input
                ref={nameInputRef}
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (editingIdx >= 0 && editingIdx < totalCount - 1) {
                      handleStepRecord(1, true);
                    } else {
                      handleSave();
                    }
                  }
                }}
                placeholder={
                  activeTab === 'teacher'
                    ? 'e.g. Mr. Tariq'
                    : activeTab === 'subject'
                      ? 'e.g. Chemistry'
                      : 'e.g. 10th EM'
                }
                className="w-full min-h-[46px] px-3.5 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] focus:outline-hidden focus:ring-2 focus:ring-[#1B4D3E] dark:focus:ring-[#4E9670]"
              />
            </div>

            {activeTab === 'teacher' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1">
                    Group
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPickerConfig({
                        isOpen: true,
                        title: 'Select Group',
                        options: ['(None)', ...QUAL_LIST],
                        current: qualInput,
                        onSelect: (v) => setQualInput(v === '(None)' ? '' : v)
                      })
                    }
                    className="w-full min-h-[46px] px-3.5 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-left flex items-center justify-between"
                  >
                    <span className={qualInput ? 'font-medium text-[#1C1D1A] dark:text-[#ECEBE6]' : 'text-[#7C7A72]'}>
                      {qualInput || 'Select group'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#7C7A72]" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1">
                    Grade
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPickerConfig({
                        isOpen: true,
                        title: 'Select Grade',
                        options: ['(None)', ...RANK_LIST],
                        current: rankInput,
                        onSelect: (v) => setRankInput(v === '(None)' ? '' : v)
                      })
                    }
                    className="w-full min-h-[46px] px-3.5 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-left flex items-center justify-between"
                  >
                    <span className={rankInput ? 'font-medium text-[#1C1D1A] dark:text-[#ECEBE6]' : 'text-[#7C7A72]'}>
                      {rankInput || 'Select grade'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#7C7A72]" />
                  </button>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1">
                    Designation
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPickerConfig({
                        isOpen: true,
                        title: 'Select Designation',
                        options: ['(None)', ...DESIG_LIST],
                        current: desigInput,
                        onSelect: (v) => setDesigInput(v === '(None)' ? '' : v)
                      })
                    }
                    className="w-full min-h-[46px] px-3.5 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-left flex items-center justify-between"
                  >
                    <span className={desigInput ? 'font-medium text-[#1C1D1A] dark:text-[#ECEBE6]' : 'text-[#7C7A72]'}>
                      {desigInput || 'Select designation'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#7C7A72]" />
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'class' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1">
                    Class Incharge
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPickerConfig({
                        isOpen: true,
                        title: 'Select Incharge',
                        options: ['(None)', ...data.teachers],
                        current: inchargeInput,
                        onSelect: (v) => setInchargeInput(v === '(None)' ? '' : v)
                      })
                    }
                    className="w-full min-h-[46px] px-3.5 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-left flex items-center justify-between"
                  >
                    <span className={inchargeInput ? 'font-medium text-[#1C1D1A] dark:text-[#ECEBE6]' : 'text-[#7C7A72]'}>
                      {inchargeInput || 'Select incharge'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#7C7A72]" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] mb-1">
                    Section (optional)
                  </label>
                  <input
                    type="text"
                    value={sectionInput}
                    onChange={(e) => setSectionInput(e.target.value)}
                    placeholder="e.g. High Section"
                    className="w-full min-h-[46px] px-3.5 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] focus:outline-hidden focus:ring-2 focus:ring-[#1B4D3E] dark:focus:ring-[#4E9670]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 mt-4">
            <button
              type="button"
              onMouseDown={(e) => { if (editingIdx >= 0) e.preventDefault(); }}
              onClick={handleSave}
              className="flex-1 min-h-[46px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-1.5"
            >
              {editingIdx >= 0 ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{editingIdx >= 0 ? 'Save' : 'Add to List'}</span>
            </button>

            {editingIdx >= 0 && editingIdx < totalCount - 1 && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleStepRecord(1, true)}
                className="min-h-[46px] px-3.5 bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E] font-semibold text-xs rounded-xl transition-colors flex items-center gap-1"
              >
                <span>Save &amp; Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}

            {editingIdx >= 0 && (
              <button
                type="button"
                onClick={resetForm}
                className="min-h-[46px] px-3.5 bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] text-[#5C5B55] dark:text-[#A6A59D] font-semibold text-xs rounded-xl transition-colors"
              >
                Cancel
              </button>
            )}
          </div>
        </div>

        {/* Saved List */}
        <div className="lg:col-span-7 bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden">
          <div className="p-3.5 sm:p-4 border-b border-[#E2DFD7] dark:border-[#2D302A] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-[0.06em] text-[#5C5B55] dark:text-[#A6A59D]">
                Saved {activeTab === 'teacher' ? 'Teachers' : activeTab === 'subject' ? 'Subjects' : 'Classes'}
              </h4>
              <span className="text-xs font-mono text-[#7C7A72] dark:text-[#82817A] tabular-nums sm:hidden">
                {totalCount}
              </span>
            </div>

            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-4 h-4 text-[#7C7A72] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={`Filter ${activeTab}s...`}
                className="w-full min-h-[44px] pl-9 pr-9 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] focus:outline-hidden focus:ring-2 focus:ring-[#1B4D3E] dark:focus:ring-[#4E9670]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear filter"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-[#7C7A72]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
            {activeTab === 'teacher' &&
              filteredTeachers.map(({ t, idx }) => {
                const info = data.teacherInfo[t] || { qual: '', rank: '', desig: '' };
                const meta = [info.rank, info.qual, info.desig].filter(Boolean).join(' · ');
                const isEditing = editingIdx === idx;
                return (
                  <div
                    key={t}
                    className={`px-3.5 py-2 flex items-center justify-between gap-2 transition-colors ${
                      isEditing ? 'bg-[#E6F0EC]/70 dark:bg-[#192C23]/70' : 'hover:bg-[#F6F5F1]/60 dark:hover:bg-[#222520]/50'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-3">
                      <span className="w-6 text-right font-mono text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">{t}</div>
                        {meta && (
                          <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] truncate">{meta}</div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {!q && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleMove(idx, -1)}
                            disabled={idx === 0}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-20 rounded-xl"
                            title="Move up"
                            aria-label={`Move ${t} up`}
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMove(idx, 1)}
                            disabled={idx === data.teachers.length - 1}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-20 rounded-xl"
                            title="Move down"
                            aria-label={`Move ${t} down`}
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleEdit(idx)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#1B4D3E] dark:text-[#6BB68E] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] rounded-xl"
                        title="Edit"
                        aria-label={`Edit ${t}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(idx)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#991B1B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1818] rounded-xl"
                        title="Remove"
                        aria-label={`Remove ${t}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

            {activeTab === 'subject' &&
              filteredSubjects.map(({ s, idx }) => {
                const isEditing = editingIdx === idx;
                return (
                  <div
                    key={s}
                    className={`px-3.5 py-2 flex items-center justify-between gap-2 transition-colors ${
                      isEditing ? 'bg-[#E6F0EC]/70 dark:bg-[#192C23]/70' : 'hover:bg-[#F6F5F1]/60 dark:hover:bg-[#222520]/50'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-3">
                      <span className="w-6 text-right font-mono text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums shrink-0">
                        {idx + 1}
                      </span>
                      <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">{s}</div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {!q && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleMove(idx, -1)}
                            disabled={idx === 0}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-20 rounded-xl"
                            title="Move up"
                            aria-label={`Move ${s} up`}
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMove(idx, 1)}
                            disabled={idx === data.subjects.length - 1}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-20 rounded-xl"
                            title="Move down"
                            aria-label={`Move ${s} down`}
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleEdit(idx)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#1B4D3E] dark:text-[#6BB68E] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] rounded-xl"
                        title="Edit"
                        aria-label={`Edit ${s}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(idx)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#991B1B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1818] rounded-xl"
                        title="Remove"
                        aria-label={`Remove ${s}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

            {activeTab === 'class' &&
              filteredClasses.map(({ c, idx }) => {
                const isEditing = editingIdx === idx;
                return (
                  <div
                    key={c[0]}
                    className={`px-3.5 py-2 flex items-center justify-between gap-2 transition-colors ${
                      isEditing ? 'bg-[#E6F0EC]/70 dark:bg-[#192C23]/70' : 'hover:bg-[#F6F5F1]/60 dark:hover:bg-[#222520]/50'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-3">
                      <span className="w-6 text-right font-mono text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">{c[0]}</div>
                        <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] truncate">
                          {c[1] ? `Incharge: ${c[1]}` : 'No incharge'}
                          {c[2] ? ` · ${c[2]}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {!q && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleMove(idx, -1)}
                            disabled={idx === 0}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-20 rounded-xl"
                            title="Move up"
                            aria-label={`Move ${c[0]} up`}
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMove(idx, 1)}
                            disabled={idx === data.classes.length - 1}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-20 rounded-xl"
                            title="Move down"
                            aria-label={`Move ${c[0]} down`}
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleEdit(idx)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#1B4D3E] dark:text-[#6BB68E] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] rounded-xl"
                        title="Edit"
                        aria-label={`Edit ${c[0]}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(idx)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#991B1B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1818] rounded-xl"
                        title="Remove"
                        aria-label={`Remove ${c[0]}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

            {((activeTab === 'teacher' && filteredTeachers.length === 0) ||
              (activeTab === 'subject' && filteredSubjects.length === 0) ||
              (activeTab === 'class' && filteredClasses.length === 0)) && (
              <div className="p-8 text-center text-sm text-[#7C7A72]">
                {q ? `No matches for "${searchQuery}".` : 'No records added yet.'}
              </div>
            )}
          </div>
        </div>
      </div>

      <MaterialBottomSheet
        isOpen={pickerConfig.isOpen}
        onClose={() => setPickerConfig(prev => ({ ...prev, isOpen: false }))}
        title={pickerConfig.title}
        options={pickerConfig.options}
        currentValue={pickerConfig.current}
        onSelect={pickerConfig.onSelect}
      />

      <ConfirmModal
        isOpen={confirmState.isOpen}
        options={confirmState.options}
        onConfirm={(val) => {
          confirmState.action?.(val);
          setConfirmState(prev => ({ ...prev, isOpen: false }));
        }}
        onCancel={() => setConfirmState(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
