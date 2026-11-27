import { formatPeriodsDW, periodsHeading } from '../utils/periodsDW';
import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useTimetable } from '../context/TimetableContext';
import { ActiveTab } from '../types/timetable';
import { dateKey } from '../utils/dates';
import { useNow } from '../hooks/useNow';
import {
  getLiveScheduleStatus,
  getClassAllocationsForPeriod,
  getSchoolDayIndex,
  getDaySchedule
} from '../utils/liveSchedule';
import {
  Users,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Search,
  X,
  UserX
} from 'lucide-react';

interface DashboardViewProps {
  onNavigate: (tab: ActiveTab, context?: { period?: number; teacher?: string; className?: string }) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const {
    data,
    getTeacherTotalPeriods,
    collectTimetableIssues,
    getLeavesForDate,
    getLongLeavesForDate
  } = useTimetable();

  const now = useNow(10000);
  const [todayKey, setTodayKey] = useState(() => dateKey());
  const [hideQuickStart, setHideQuickStart] = useState(() => localStorage.getItem('utHideGS') === '1');

  const [isWorkloadOpen, setIsWorkloadOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('utWorkloadOpen') === 'true';
    } catch {
      return false;
    }
  });

  const toggleWorkload = useCallback(() => {
    setIsWorkloadOpen(prev => {
      const next = !prev;
      try {
        localStorage.setItem('utWorkloadOpen', String(next));
      } catch (e) {
        console.warn('Could not save utWorkloadOpen:', e);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onVis = () => setTodayKey(dateKey());
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const todayLeaves = useMemo(() => getLeavesForDate(todayKey), [getLeavesForDate, todayKey]);
  const longLeaves = useMemo(() => getLongLeavesForDate(todayKey), [getLongLeavesForDate, todayKey]);
  const issues = useMemo(() => collectTimetableIssues(), [collectTimetableIssues]);

  const conflictIssues = useMemo(
    () => issues.filter(x => x.kind.toLowerCase() === 'conflict' || x.level === 'error'),
    [issues]
  );
  const subjectRepeatIssues = useMemo(
    () => issues.filter(x => x.kind.toLowerCase() === 'subjectrepeat'),
    [issues]
  );
  const otherWarns = useMemo(
    () => issues.filter(
      x => x.level === 'warn' && x.kind.toLowerCase() !== 'conflict' && x.kind.toLowerCase() !== 'subjectrepeat'
    ),
    [issues]
  );

  const formattedDate = useMemo(() => {
    return now.toLocaleDateString(undefined, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }, [now]);

  const formattedTime = useMemo(() => {
    return now.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit'
    });
  }, [now]);

  const liveStatus = useMemo(() => getLiveScheduleStatus(data, now), [data, now]);
  const [selectedPeriodIndex, setSelectedPeriodIndex] = useState<number | null>(null);

  const effectivePeriodIndex = selectedPeriodIndex !== null ? selectedPeriodIndex : liveStatus.activePeriodIndex;
  const isViewingLive = selectedPeriodIndex === null || selectedPeriodIndex === liveStatus.activePeriodIndex;

  const periodChipsRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const row = periodChipsRef.current;
    if (!row || effectivePeriodIndex < 0) return;
    const chip = row.querySelector<HTMLElement>(`[data-period-index="${effectivePeriodIndex}"]`);
    if (!chip) return;
    const target = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
    row.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
  }, [effectivePeriodIndex, data.periods.length]);

  const currentDayIndex = useMemo(() => getSchoolDayIndex(now), [now]);
  const daySchedule = useMemo(() => getDaySchedule(data, currentDayIndex), [data, currentDayIndex]);

  const [classSearch, setClassSearch] = useState('');
  const [isClassGridCollapsed, setIsClassGridCollapsed] = useState(false);

  const allocations = useMemo(() => {
    return getClassAllocationsForPeriod(
      data,
      currentDayIndex,
      effectivePeriodIndex,
      todayLeaves,
      longLeaves
    );
  }, [data, currentDayIndex, effectivePeriodIndex, todayLeaves, longLeaves]);

  const filteredAllocations = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return allocations;
    return allocations.filter(a =>
      a.className.toLowerCase().includes(q) ||
      a.teacher.toLowerCase().includes(q) ||
      a.subject.toLowerCase().includes(q) ||
      (a.slot2Teacher && a.slot2Teacher.toLowerCase().includes(q)) ||
      (a.slot2Subject && a.slot2Subject.toLowerCase().includes(q))
    );
  }, [allocations, classSearch]);

  const handleGoToSubstitute = useCallback((teacherName: string) => {
    try {
      localStorage.setItem('utAbsentTeacher', teacherName);
    } catch { /* ignore */ }
    onNavigate('substitute', { teacher: teacherName });
  }, [onNavigate]);

  const effectivePeriodNum = data.periods[effectivePeriodIndex] || (effectivePeriodIndex + 1);
  const effectiveSlot = useMemo(
    () => daySchedule.periodSlots.find(s => s.periodIndex === effectivePeriodIndex),
    [daySchedule.periodSlots, effectivePeriodIndex]
  );

  const lastSavedText = useMemo(() => {
    const t = Number(localStorage.getItem('utLastSaved') || 0);
    if (!t) return 'Offline local storage';
    const m = Math.floor((Date.now() - t) / 60000);
    if (m < 1) return 'Saved just now';
    if (m < 60) return `Saved ${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `Saved ${h}h ago`;
    return `Saved ${Math.floor(h / 24)}d ago`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, now]);

  return (
    <div className="space-y-5">
      {/* 1. School Header Strip (clean, zero sparkle kicker) */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight truncate">
            {data.schoolName || 'My School'}
          </h1>
          <p className="text-xs sm:text-sm text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 tabular-nums">
            {[
              data.academicYear ? `Session ${data.academicYear}` : 'Academic Timetable',
              data.printNote || '',
              lastSavedText
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('editor')}
          className="min-h-[44px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] rounded-xl text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 shrink-0 self-start sm:self-auto"
        >
          <span>Open Editor</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Dismissible Quick Start Banner */}
      {!hideQuickStart && (
        <div className="bg-[#E6F0EC] dark:bg-[#192C23] border border-[#C6DDD3] dark:border-[#264234] rounded-2xl p-4 relative">
          <button
            type="button"
            onClick={() => {
              localStorage.setItem('utHideGS', '1');
              setHideQuickStart(true);
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center absolute top-1 right-1 text-[#1B4D3E] dark:text-[#6BB68E] rounded-xl"
            aria-label="Dismiss quick start"
          >
            <X className="w-4 h-4" />
          </button>
          <h3 className="text-sm font-bold text-[#1B4D3E] dark:text-[#86EFAC] mb-1.5 pr-8">
            Quick Start Guide
          </h3>
          <ol className="text-xs sm:text-sm space-y-1 list-decimal pl-5 text-[#1C1D1A] dark:text-[#ECEBE6]">
            <li>Configure school name, periods, days, and break in <strong>School Setup</strong>.</li>
            <li>Add teachers, subjects, and classes in <strong>Master Data</strong>.</li>
            <li>Assign schedules in <strong>Timetable Editor</strong> (Fast Edit or Full Grid).</li>
            <li>View, share, or print A4 sheets from <strong>View Timetables</strong> and <strong>Print Studio</strong>.</li>
          </ol>
        </div>
      )}

      {/* 2. Key Metrics Band (Flat, Hairline-Divided, Tabular Numerals) */}
      <div className="bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 divide-x divide-[#E2DFD7] dark:divide-[#2D302A] overflow-hidden">
        {[
          { label: 'Classes', value: data.classes.length },
          { label: 'Teachers', value: data.teachers.length },
          { label: 'Periods / Day', value: data.periods.length },
          { label: 'Subjects', value: data.subjects.length },
          { label: 'Days / Week', value: data.daysPerWeek }
        ].map((metric, i) => (
          <div
            key={metric.label}
            className={`px-4 py-3.5 ${i === 4 ? 'col-span-2 sm:col-span-1' : ''}`}
          >
            <div className="text-2xl font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tabular-nums font-mono leading-tight">
              {metric.value}
            </div>
            <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 font-medium">
              {metric.label}
            </div>
          </div>
        ))}
      </div>

      {/* 3. Live Schedule ("Right Now in School") */}
      <section className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-6 border border-[#E2DFD7] dark:border-[#2D302A] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight">
              Right Now in School
            </h2>
            <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 tabular-nums">
              {formattedDate} · <span className="font-mono font-semibold text-[#1C1D1A] dark:text-[#ECEBE6]">{formattedTime}</span>
              {daySchedule.isFridayTimings && ` · ${daySchedule.dayName} Timings`}
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold tabular-nums self-start sm:self-auto">
            <Clock className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
            <span className="text-[#1C1D1A] dark:text-[#ECEBE6]">{liveStatus.title}</span>
            {liveStatus.remainingMinutes > 0 && (
              <>
                <span className="text-[#7C7A72]">·</span>
                <span className="font-mono text-[#1B4D3E] dark:text-[#6BB68E]">
                  {liveStatus.remainingMinutes}m left
                </span>
              </>
            )}
          </div>
        </div>

        {(liveStatus.type === 'period' || liveStatus.type === 'break' || liveStatus.type === 'assembly') && (
          <div className="space-y-1">
            <div className="h-1.5 w-full bg-[#EFECE5] dark:bg-[#222520] rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-500 ${
                  liveStatus.type === 'break' ? 'bg-[#B45309]' : 'bg-[#1B4D3E] dark:bg-[#4E9670]'
                }`}
                style={{ width: `${liveStatus.progressPercent}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#7C7A72] dark:text-[#82817A]">
              <span>{liveStatus.currentSlot?.startStr || '—'}</span>
              <span>{liveStatus.progressPercent}%</span>
              <span>{liveStatus.currentSlot?.endStr || '—'}</span>
            </div>
          </div>
        )}

        {/* Period Jumper Strip */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D]">
              Period Jumper {!isViewingLive && '· Previewing'}
            </span>
            {!isViewingLive && (
              <button
                type="button"
                onClick={() => setSelectedPeriodIndex(null)}
                className="min-h-[36px] px-2 text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] hover:underline"
              >
                Back to Live
              </button>
            )}
          </div>

          <div ref={periodChipsRef} className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setSelectedPeriodIndex(null)}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold shrink-0 transition-colors border ${
                isViewingLive
                  ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] border-transparent'
                  : 'bg-[#F6F5F1] dark:bg-[#222520] text-[#1C1D1A] dark:text-[#ECEBE6] border-[#E2DFD7] dark:border-[#2D302A]'
              }`}
            >
              Live
            </button>

            {data.periods.map((pNum, pi) => {
              const slot = daySchedule.periodSlots.find(s => s.periodIndex === pi);
              const isSelected = effectivePeriodIndex === pi;
              const isLivePeriod = liveStatus.type === 'period' && liveStatus.activePeriodIndex === pi;

              return (
                <button
                  key={pNum}
                  data-period-index={pi}
                  type="button"
                  onClick={() => setSelectedPeriodIndex(pi)}
                  className={`min-h-[44px] min-w-[56px] px-3 rounded-xl text-xs font-semibold shrink-0 transition-colors flex flex-col items-center justify-center border tabular-nums ${
                    isSelected
                      ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] border-transparent'
                      : isLivePeriod
                        ? 'bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E] border-[#1B4D3E] dark:border-[#4E9670]'
                        : 'bg-[#F6F5F1] dark:bg-[#222520] text-[#1C1D1A] dark:text-[#ECEBE6] border-[#E2DFD7] dark:border-[#2D302A] hover:bg-[#EFECE5] dark:hover:bg-[#2C3029]'
                  }`}
                >
                  <span>P{pNum}</span>
                  {slot?.startStr && (
                    <span className={`text-[10px] font-mono leading-none mt-0.5 ${isSelected ? 'opacity-80' : 'text-[#7C7A72] dark:text-[#82817A]'}`}>
                      {slot.startStr}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Class Allocations Header + Filter */}
        <div className="pt-3 border-t border-[#E2DFD7] dark:border-[#2D302A] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tabular-nums">
                Classes in Period {effectivePeriodNum}
              </h3>
              <p className="text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums">
                {[
                  effectiveSlot?.startStr ? `${effectiveSlot.startStr} – ${effectiveSlot.endStr}` : '',
                  `${filteredAllocations.length} of ${allocations.length} classes`
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsClassGridCollapsed(prev => !prev)}
              aria-label={isClassGridCollapsed ? 'Expand class grid' : 'Collapse class grid'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] transition-colors shrink-0"
            >
              {isClassGridCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            </button>
          </div>

          {!isClassGridCollapsed && (
            <>
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7C7A72] pointer-events-none" />
                <input
                  type="text"
                  value={classSearch}
                  onChange={e => setClassSearch(e.target.value)}
                  placeholder="Filter by class, subject, or teacher..."
                  className="w-full min-h-[44px] pl-10 pr-10 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] focus:outline-hidden focus:ring-2 focus:ring-[#1B4D3E] dark:focus:ring-[#4E9670]"
                />
                {classSearch && (
                  <button
                    type="button"
                    onClick={() => setClassSearch('')}
                    aria-label="Clear filter"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-[#7C7A72]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {filteredAllocations.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#7C7A72]">
                  No classes match &ldquo;{classSearch}&rdquo;.
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  {filteredAllocations.map(alloc => {
                    const hasAbsent = alloc.isTeacherOnLeave || alloc.isSlot2TeacherOnLeave;
                    const absentTeacher = alloc.isTeacherOnLeave ? alloc.teacher : alloc.slot2Teacher;

                    return (
                      <div
                        key={alloc.className}
                        role={hasAbsent && absentTeacher ? 'button' : undefined}
                        tabIndex={hasAbsent && absentTeacher ? 0 : undefined}
                        onClick={hasAbsent && absentTeacher ? () => handleGoToSubstitute(absentTeacher) : undefined}
                        onKeyDown={hasAbsent && absentTeacher ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleGoToSubstitute(absentTeacher);
                          }
                        } : undefined}
                        className={`p-3 rounded-xl border text-xs flex flex-col justify-between min-h-[92px] transition-colors ${
                          hasAbsent
                            ? 'bg-[#FEF9EB] dark:bg-[#292214] border-[#F59E0B]/60 dark:border-[#785315] cursor-pointer hover:border-[#D97706]'
                            : alloc.isFree
                              ? 'bg-[#FAF9F6] dark:bg-[#151714] border-[#E2DFD7] dark:border-[#2D302A]'
                              : 'bg-[#F6F5F1]/60 dark:bg-[#151714] border-[#E2DFD7] dark:border-[#2D302A]'
                        }`}
                      >
                        <div>
                          <div className="flex items-baseline justify-between gap-1.5">
                            <span className="font-bold text-sm text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
                              {alloc.className}
                            </span>
                            {alloc.section && (
                              <span className="text-[11px] text-[#7C7A72] dark:text-[#82817A] shrink-0">
                                {alloc.section}
                              </span>
                            )}
                          </div>

                          <div className={`mt-1 text-xs font-semibold truncate ${
                            alloc.isFree
                              ? 'text-[#7C7A72] dark:text-[#82817A] font-normal'
                              : 'text-[#1B4D3E] dark:text-[#6BB68E]'
                          }`}>
                            {alloc.subject}
                            {alloc.slot2Subject && ` + ${alloc.slot2Subject}`}
                          </div>
                        </div>

                        <div className="pt-2 mt-2 border-t border-[#E2DFD7]/80 dark:border-[#2D302A]">
                          {alloc.isTeacherOnLeave ? (
                            <div className="flex items-center justify-between gap-1 text-[#92400E] dark:text-[#FBBF24] font-semibold">
                              <span className="truncate flex items-center gap-1">
                                <UserX className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{alloc.teacher}</span>
                              </span>
                              <span className="text-[11px] underline shrink-0">Sub →</span>
                            </div>
                          ) : (
                            <div className="text-[#5C5B55] dark:text-[#A6A59D] truncate">
                              {alloc.teacher}
                            </div>
                          )}

                          {alloc.slot2Teacher && (
                            <div className={`text-[11px] truncate mt-0.5 ${
                              alloc.isSlot2TeacherOnLeave
                                ? 'text-[#92400E] dark:text-[#FBBF24] font-semibold'
                                : 'text-[#7C7A72] dark:text-[#82817A]'
                            }`}>
                              + {alloc.slot2Teacher}
                              {alloc.isSlot2TeacherOnLeave && ' · On leave'}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* 4. Schedule Health & Staff On Leave (2-col on desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Schedule Health */}
        <div
          className={`rounded-2xl p-4 sm:p-5 border ${
            conflictIssues.length
              ? 'bg-[#FDF2F2] dark:bg-[#2A1818] border-[#FECACA] dark:border-[#5C2323]'
              : subjectRepeatIssues.length
                ? 'bg-[#EEF2FF] dark:bg-[#1B2038] border-[#C7D2FE] dark:border-[#373F6B]'
                : otherWarns.length
                  ? 'bg-[#FEF9EB] dark:bg-[#292214] border-[#FDE68A] dark:border-[#6B4B16]'
                  : 'bg-white dark:bg-[#1A1C19] border-[#E2DFD7] dark:border-[#2D302A]'
          }`}
        >
          <div className="flex items-start gap-3">
            {conflictIssues.length ? (
              <AlertTriangle className="w-5 h-5 text-[#991B1B] dark:text-[#F87171] shrink-0 mt-0.5" />
            ) : subjectRepeatIssues.length ? (
              <AlertTriangle className="w-5 h-5 text-[#3730A3] dark:text-[#A5B4FC] shrink-0 mt-0.5" />
            ) : otherWarns.length ? (
              <AlertTriangle className="w-5 h-5 text-[#92400E] dark:text-[#FBBF24] shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0 mt-0.5" />
            )}

            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tabular-nums">
                {conflictIssues.length && subjectRepeatIssues.length
                  ? `${conflictIssues.length} Teacher Conflict${conflictIssues.length > 1 ? 's' : ''} · ${subjectRepeatIssues.length} Repeated Subject${subjectRepeatIssues.length > 1 ? 's' : ''}`
                  : conflictIssues.length
                    ? `${conflictIssues.length} Conflict${conflictIssues.length > 1 ? 's' : ''} Detected`
                    : subjectRepeatIssues.length
                      ? `${subjectRepeatIssues.length} Repeated Subject${subjectRepeatIssues.length > 1 ? 's' : ''} Detected`
                      : otherWarns.length
                        ? `${otherWarns.length} Schedule Notice${otherWarns.length > 1 ? 's' : ''}`
                        : 'Timetable is Conflict-Free'}
              </h3>
              <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
                {conflictIssues.length && subjectRepeatIssues.length
                  ? 'Some teachers are double-booked and some classes have repeated subjects on the same day.'
                  : conflictIssues.length
                    ? 'Teachers are double-booked in multiple classes during the same period.'
                    : subjectRepeatIssues.length
                      ? 'The same subject appears more than once in a class on the same day. Open Editor to adjust or allow.'
                      : otherWarns.length
                        ? 'Some periods require review.'
                        : 'All classes, periods, subjects, and teacher schedules are aligned.'}
              </p>

              {(conflictIssues.length > 0 || subjectRepeatIssues.length > 0 || otherWarns.length > 0) && (
                <ul className={`mt-3 divide-y ${
                  conflictIssues.length
                    ? 'divide-[#FECACA]/70 dark:divide-[#5C2323]'
                    : subjectRepeatIssues.length
                      ? 'divide-[#C7D2FE]/70 dark:divide-[#373F6B]'
                      : 'divide-[#FDE68A]/70 dark:divide-[#6B4B16]'
                }`}>
                  {[...conflictIssues, ...subjectRepeatIssues, ...otherWarns].slice(0, 5).map((issue, idx) => {
                    const isTeacherConflict = issue.kind.toLowerCase() === 'conflict' && issue.period !== undefined && issue.teacher;
                    const isSubjectRepeat = issue.kind.toLowerCase() === 'subjectrepeat' && issue.period !== undefined && issue.className;
                    return (
                      <li key={idx} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <span className={`font-medium leading-snug ${
                          isSubjectRepeat
                            ? 'text-[#3730A3] dark:text-[#A5B4FC]'
                            : 'text-[#1C1D1A] dark:text-[#ECEBE6]'
                        }`}>
                          {issue.text}
                        </span>
                        {isTeacherConflict && (
                          <button
                            type="button"
                            onClick={() => onNavigate('editor', { period: issue.period, teacher: issue.teacher })}
                            className="min-h-[36px] px-3 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] text-white dark:text-[#0B1610] rounded-lg font-semibold shrink-0 transition-colors cursor-pointer"
                          >
                            Fix →
                          </button>
                        )}
                        {isSubjectRepeat && (
                          <button
                            type="button"
                            onClick={() => onNavigate('editor', { period: issue.period, className: issue.className })}
                            className="min-h-[36px] px-3 bg-[#3730A3] hover:bg-[#312E81] dark:bg-[#818CF8] dark:hover:bg-[#A5B4FC] text-white dark:text-[#0F1226] rounded-lg font-semibold shrink-0 transition-colors cursor-pointer"
                          >
                            Fix →
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>

        {/* Staff On Leave Today */}
        <div className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-5 border border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2.5">
              <Calendar className="w-5 h-5 text-[#92400E] dark:text-[#FBBF24] shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
                  Staff On Leave Today
                </h3>
                <p className="text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums">{formattedDate}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('substitute')}
              className="min-h-[44px] px-3 text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] hover:underline shrink-0"
            >
              Substitute Board →
            </button>
          </div>

          {todayLeaves.length === 0 ? (
            <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] py-3">
              All staff are present today. No substitutions required.
            </p>
          ) : (
            <div className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
              {todayLeaves.map(t => {
                const ll = longLeaves.find(x => x.teacher === t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleGoToSubstitute(t)}
                    className="w-full min-h-[44px] py-2 flex items-center justify-between gap-2 text-left hover:bg-[#F6F5F1] dark:hover:bg-[#222520] px-2 -mx-2 rounded-lg transition-colors"
                  >
                    <span className="text-sm font-semibold text-[#92400E] dark:text-[#FBBF24] truncate">
                      {t}
                      {ll && (
                        <span className="font-normal text-[#7C7A72] dark:text-[#82817A]">
                          {' '}· {ll.reason || 'Long leave'}
                        </span>
                      )}
                    </span>
                    <span className="text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] shrink-0">
                      Cover →
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 5. Collapsible Teacher Weekly Workload */}
      <div className="bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3">
          <button
            type="button"
            onClick={toggleWorkload}
            aria-expanded={isWorkloadOpen}
            aria-controls="teacher-workload-content"
            className="flex-1 min-h-[44px] flex items-center gap-3 text-left"
          >
            <Users className="w-5 h-5 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
                Teacher Weekly Workload
              </h3>
              <p className="text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums">
                {data.teachers.length} teachers · {isWorkloadOpen ? 'Tap to collapse' : 'Tap to expand'}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('roster')}
              className="min-h-[44px] px-3 text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] hover:underline whitespace-nowrap"
            >
              Roster →
            </button>
            <button
              type="button"
              onClick={toggleWorkload}
              aria-label={isWorkloadOpen ? 'Collapse workload' : 'Expand workload'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] rounded-xl hover:bg-[#F6F5F1] dark:hover:bg-[#222520]"
            >
              <ChevronDown className={`w-5 h-5 transition-transform duration-200 ${isWorkloadOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {isWorkloadOpen && (
          <div id="teacher-workload-content" className="border-t border-[#E2DFD7] dark:border-[#2D302A] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#EFECE5] dark:bg-[#222520] border-b border-[#E2DFD7] dark:border-[#2D302A]">
                <tr>
                  <th className="py-2.5 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D]">Teacher</th>
                  <th className="py-2.5 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D]">Group · Grade</th>
                  <th className="py-2.5 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D] text-right">
                    {periodsHeading(data.periodsDisplay)}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
                {data.teachers.map(t => {
                  const info = data.teacherInfo[t] || { qual: '', rank: '', desig: '' };
                  const count = getTeacherTotalPeriods(t);
                  return (
                    <tr key={t} className="hover:bg-[#F6F5F1]/60 dark:hover:bg-[#222520]/50">
                      <td className="py-2.5 px-4 font-semibold text-[#1C1D1A] dark:text-[#ECEBE6]">{t}</td>
                      <td className="py-2.5 px-4 text-[#5C5B55] dark:text-[#A6A59D]">
                        {[info.rank, info.qual].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-[#1B4D3E] dark:text-[#6BB68E] tabular-nums">
                        {formatPeriodsDW(count, data.daysPerWeek, data.periodsDisplay)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
