import React, { useState, useRef, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { useTimetable, TimetableIssue } from '../context/TimetableContext';
import { useToast } from '../context/ToastContext';
import { useShare, triggerBlobDownload } from '../context/ShareContext';
import { shareSavedDownload } from '../utils/nativeFiles';
import { getNativeStorageMetrics, NativeStorageMetrics } from '../utils/nativeStorage';
import { ConfirmModal, ConfirmDialogOptions } from '../components/ConfirmModal';
import { ActiveTab, PeriodTime, PeriodsDisplay, DAY_NAMES } from '../types/timetable';
import {
  Settings,
  Clock,
  Save,
  Download,
  Upload,
  AlertTriangle,
  FolderOpen,
  Image as ImageIcon,
  ShieldCheck,
  ChevronDown,
  ArrowRight,
  Share2,
  Database,
  RotateCcw,
  Trash2
} from 'lucide-react';

interface SchoolSetupViewProps {
  onNavigate?: (tab: ActiveTab, ctx?: { period?: number; teacher?: string; className?: string }) => void;
}

/* ============================================================
   TIME FORMATTING HELPERS
   ============================================================ */

function parseTimeInput(raw: string): { hour: number; minute: number; suffix: 'AM' | 'PM' | null } | null {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return null;
  const m = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!m) return null;
  const hour = parseInt(m[1], 10);
  const minute = parseInt(m[2], 10);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  const suffix = (m[3] as 'AM' | 'PM' | undefined) || null;
  return { hour, minute, suffix };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function minToStr(m: number): string {
  const total = ((Math.round(m) % 1440) + 1440) % 1440;
  const h = Math.floor(total / 60);
  const mm = total % 60;
  const suffix = h < 12 ? 'AM' : 'PM';
  return `${pad2(h % 12 || 12)}:${pad2(mm)} ${suffix}`;
}

function minToInput(m: number | null): string {
  if (m == null) return '';
  const total = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

function inputToMin(v: string): number | null {
  const m = String(v || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function strToMin(raw?: string): number | null {
  const p = parseTimeInput(raw || '');
  if (!p) return null;
  let h = p.hour;
  if (p.suffix === 'PM' && h < 12) h += 12;
  else if (p.suffix === 'AM' && h === 12) h = 0;
  else if (!p.suffix && h >= 1 && h <= 6) h += 12;
  return h * 60 + p.minute;
}

interface RowOverride { dur: number | null; gap: number | null }
interface TimeModel {
  start: number | null;
  dur: number;
  bm: number;
  rows: RowOverride[];
}
interface CalcRow { st: number; en: number; dur: number; gap: number; durManual: boolean; gapManual: boolean; prevEnd: number }

const DEFAULT_DUR = 30;
const DEFAULT_BREAK = 20;

function emptyRows(n: number): RowOverride[] {
  return Array.from({ length: n }, () => ({ dur: null, gap: null }));
}

function cloneRows(model: TimeModel, n: number): RowOverride[] {
  return Array.from({ length: n }, (_, i) => ({ ...(model.rows[i] ?? { dur: null, gap: null }) }));
}

function inferModel(times: PeriodTime[], ba: number, n: number): TimeModel {
  const mins = Array.from({ length: n }, (_, i) => ({
    s: strToMin(times[i]?.start),
    e: strToMin(times[i]?.end)
  }));
  const start = mins[0]?.s ?? null;
  if (start == null) return { start: null, dur: DEFAULT_DUR, bm: DEFAULT_BREAK, rows: emptyRows(n) };

  let dur = DEFAULT_DUR;
  if (mins[0].e != null && mins[0].e > start) dur = mins[0].e - start;

  let bm = DEFAULT_BREAK;
  if (ba > 0 && ba < n && mins[ba].s != null && mins[ba - 1].e != null) {
    bm = Math.max(0, (mins[ba].s as number) - (mins[ba - 1].e as number));
  }

  const rows = emptyRows(n);
  let cur = dur;
  for (let i = 1; i < n; i++) {
    const { s, e } = mins[i];
    const prevEnd = mins[i - 1].e;
    if (s != null && prevEnd != null) {
      const g = s - prevEnd;
      const def = ba === i ? bm : 0;
      if (g >= 0 && g !== def) rows[i].gap = g;
    }
    if (s != null && e != null && e > s) {
      const d = e - s;
      if (d !== cur) rows[i].dur = d;
      cur = d;
    }
  }
  return { start, dur, bm, rows };
}

function calcModel(model: TimeModel, ba: number, n: number): CalcRow[] {
  if (model.start == null) return [];
  const out: CalcRow[] = [];
  let prevEnd = model.start;
  let cur = model.dur;
  for (let i = 0; i < n; i++) {
    const r = model.rows[i] ?? { dur: null, gap: null };
    if (r.dur != null) cur = r.dur;
    const gap = i === 0 ? 0 : (r.gap != null ? r.gap : (ba === i ? model.bm : 0));
    const st = i === 0 ? model.start : prevEnd + gap;
    const en = st + cur;
    out.push({ st, en, dur: cur, gap, durManual: r.dur != null, gapManual: r.gap != null, prevEnd });
    prevEnd = en;
  }
  return out;
}

/* ============================================================
   SHARED FIELD STYLES
   ============================================================ */

const fieldCls =
  'w-full min-h-[44px] px-3 py-2 bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm font-medium text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] dark:placeholder:text-[#82817A] focus:outline-none focus:border-[#1B4D3E] dark:focus:border-[#4E9670] transition-colors dark:[color-scheme:dark]';
const compactTimeFieldCls =
  'w-full min-h-[44px] px-2.5 py-2 bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-xs font-mono font-semibold tabular-nums text-[#1C1D1A] dark:text-[#ECEBE6] focus:outline-none focus:border-[#1B4D3E] dark:focus:border-[#4E9670] transition-colors dark:[color-scheme:dark]';
const editedCls = '!border-[#1B4D3E] dark:!border-[#4E9670]';

// Number input that commits on blur / Enter
const MinInput: React.FC<{ value: number; onCommit: (v: number) => void; className?: string; min?: number; ariaLabel: string }> = ({ value, onCommit, className = '', min = 0, ariaLabel }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = () => {
    const v = parseInt(text, 10);
    if (isNaN(v) || v < min) { setText(String(value)); return; }
    if (v !== value) onCommit(v);
  };
  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      aria-label={ariaLabel}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className={`${compactTimeFieldCls} text-center ${className}`}
    />
  );
};

/* ============================================================
   SCHEDULE EDITOR — one grid (normal days OR special day)
   ============================================================ */

interface ScheduleEditorProps {
  periodNums: number[];
  times: PeriodTime[];
  breakAfterValue: number;
  zeroMeans: number;
  zeroLabel: string;
  breakLabel: string;
  assembly: { start: string; end: string };
  chain: boolean;
  onBreakAfterChange: (n: number) => void;
  onTimesChange: (t: PeriodTime[], assembly?: { start: string; end: string }) => void;
  onAssemblyChange: (a: { start: string; end: string }) => void;
  onChainChange: (on: boolean) => void;
}

const ScheduleEditor: React.FC<ScheduleEditorProps> = (p) => {
  const n = p.periodNums.length;
  const ba = p.breakAfterValue > 0 ? p.breakAfterValue : p.zeroMeans;

  const sig = JSON.stringify(p.times);
  const lastSig = useRef(sig);
  const [model, setModel] = useState<TimeModel>(() => inferModel(p.times, ba, n));

  useEffect(() => {
    if (sig !== lastSig.current) {
      lastSig.current = sig;
      setModel(inferModel(p.times, ba, n));
    }
  }, [sig, ba, n, p.times]);

  const commit = (next: TimeModel, assembly?: { start: string; end: string }) => {
    setModel(next);
    if (next.start == null) return;
    const rows = calcModel(next, ba, n);
    const times: PeriodTime[] = rows.map(r => ({ start: minToStr(r.st), end: minToStr(r.en) }));
    lastSig.current = JSON.stringify(times);
    p.onTimesChange(times, assembly);
  };

  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    if (model.start != null) commit(model);
  }, [ba, n]);

  const rows = calcModel(model, ba, n);
  const hasStart = model.start != null;

  const setFirst = (m: number) => commit({ ...model, start: m });
  const setLen = (v: number) => commit({ ...model, dur: Math.max(1, v) });
  const setBreakLen = (v: number) => {
    const r = cloneRows(model, n);
    if (ba > 0 && ba < n) r[ba].gap = null;
    commit({ ...model, bm: Math.max(0, v), rows: r });
  };
  const setRowStart = (i: number, m: number) => {
    if (i === 0) return setFirst(m);
    if (!hasStart) return;
    const r = cloneRows(model, n);
    r[i].gap = Math.max(0, m - rows[i].prevEnd);
    commit({ ...model, rows: r });
  };
  const setRowEnd = (i: number, m: number) => {
    if (!hasStart) return;
    const d = Math.max(1, m - rows[i].st);
    if (i === 0) return commit({ ...model, dur: d });
    const r = cloneRows(model, n);
    r[i].dur = d;
    commit({ ...model, rows: r });
  };
  const setRowDur = (i: number, d: number) => {
    if (!hasStart) return;
    const v = Math.max(1, d);
    if (i === 0) return commit({ ...model, dur: v });
    const r = cloneRows(model, n);
    r[i].dur = v;
    commit({ ...model, rows: r });
  };
  const setRowGap = (i: number, g: number) => {
    if (i === ba) return setBreakLen(g);
    const r = cloneRows(model, n);
    r[i].gap = Math.max(0, g);
    commit({ ...model, rows: r });
  };
  const resetRow = (i: number) => {
    const r = cloneRows(model, n);
    r[i] = { dur: null, gap: null };
    commit({ ...model, rows: r });
  };
  const resetGap = (i: number) => {
    const r = cloneRows(model, n);
    r[i].gap = null;
    commit({ ...model, rows: r });
  };

  const setAssemblyStart = (v: string) => {
    const m = inputToMin(v);
    if (m == null) return;
    p.onAssemblyChange({ start: minToStr(m), end: p.assembly.end });
  };
  const setAssemblyEnd = (v: string) => {
    const m = inputToMin(v);
    if (m == null) return;
    const nextAsm = { start: p.assembly.start, end: minToStr(m) };
    if (p.chain) commit({ ...model, start: m }, nextAsm);
    else p.onAssemblyChange(nextAsm);
  };

  const labelCls = 'block text-[11px] font-bold text-[#7C7A72] dark:text-[#82817A] uppercase tracking-wider mb-1.5';

  return (
    <div className="space-y-5 pt-2">
      {/* Assembly */}
      <div className="pt-4 border-t border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="text-xs font-bold text-[#1C1D1A] dark:text-[#ECEBE6] mb-2.5">
          Assembly <span className="font-normal text-[#7C7A72] dark:text-[#82817A]">(optional)</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Starts</label>
            <input
              type="time"
              value={minToInput(strToMin(p.assembly.start))}
              onChange={(e) => setAssemblyStart(e.target.value)}
              className={compactTimeFieldCls}
            />
          </div>
          <div>
            <label className={labelCls}>Ends</label>
            <input
              type="time"
              value={minToInput(strToMin(p.assembly.end))}
              onChange={(e) => setAssemblyEnd(e.target.value)}
              className={compactTimeFieldCls}
            />
          </div>
        </div>
        <label className="min-h-[44px] inline-flex items-center gap-2.5 mt-1 text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] cursor-pointer">
          <input
            type="checkbox"
            checked={p.chain}
            onChange={(e) => p.onChainChange(e.target.checked)}
            className="w-4 h-4 accent-[#1B4D3E] dark:accent-[#4E9670] cursor-pointer"
          />
          <span>Period 1 starts when assembly ends</span>
        </label>
      </div>

      {/* Quick setup */}
      <div className="pt-4 border-t border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="text-xs font-bold text-[#1C1D1A] dark:text-[#ECEBE6] mb-2.5">Quick Setup</div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>First period starts</label>
            <input
              type="time"
              value={minToInput(model.start)}
              onChange={(e) => { const m = inputToMin(e.target.value); if (m != null) setFirst(m); }}
              className={compactTimeFieldCls}
            />
          </div>
          <div>
            <label className={labelCls}>Period length (min)</label>
            <MinInput value={model.dur} min={1} ariaLabel="Period length in minutes" onCommit={setLen} />
          </div>
          <div>
            <label className={labelCls}>Break after</label>
            <select
              value={p.breakAfterValue}
              onChange={(e) => p.onBreakAfterChange(Number(e.target.value))}
              className={compactTimeFieldCls}
            >
              <option value="0">{p.zeroLabel}</option>
              {p.periodNums.map(pn => (
                <option key={pn} value={pn}>Period {pn}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Break length (min)</label>
            <MinInput value={model.bm} min={0} ariaLabel="Break length in minutes" onCommit={setBreakLen} />
          </div>
        </div>
        <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-2.5 leading-relaxed">
          Set these four and every period fills automatically. Edit any row below and subsequent periods follow.
        </p>
      </div>

      {/* Period grid */}
      <div className="pt-4 border-t border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="text-xs font-bold text-[#1C1D1A] dark:text-[#ECEBE6] mb-2.5">Periods</div>
        {!hasStart && (
          <p className="text-xs text-[#92400E] dark:text-[#FBBF24] font-semibold mb-2.5">
            Enter the first period's start time to auto-fill the schedule.
          </p>
        )}
        <div className="grid grid-cols-[30px_minmax(0,1fr)_minmax(0,1fr)_60px_36px] gap-1.5 items-center mb-1.5 text-[10px] font-bold text-[#7C7A72] dark:text-[#82817A] uppercase tracking-wider">
          <span />
          <span>Start</span>
          <span>End</span>
          <span className="text-center">Min</span>
          <span />
        </div>

        <div className="space-y-1.5">
          {p.periodNums.map((pn, i) => {
            const r = rows[i];
            const showGap = !!r && i > 0 && (r.gap > 0 || ba === i || r.gapManual);
            const isBreak = ba === i;
            const manualRow = !!r && (r.durManual || (i > 0 && r.gapManual && !isBreak));
            return (
              <React.Fragment key={pn}>
                {showGap && r && (
                  <div className="grid grid-cols-[minmax(0,1fr)_60px_36px] gap-1.5 items-center bg-[#FEF9EB] dark:bg-[#292214] border border-[#FDE68A] dark:border-[#6B4B16] rounded-xl px-2.5 py-1.5">
                    <span className="text-xs font-semibold text-[#92400E] dark:text-[#FBBF24] font-mono tabular-nums truncate">
                      {isBreak ? (p.breakLabel || 'Break') : 'Gap'} · {minToStr(r.prevEnd)} → {minToStr(r.st)}
                    </span>
                    <MinInput
                      value={r.gap}
                      min={0}
                      ariaLabel={`${isBreak ? 'Break' : 'Gap'} length in minutes`}
                      className={r.gapManual && !isBreak ? editedCls : ''}
                      onCommit={(v) => setRowGap(i, v)}
                    />
                    {r.gapManual && !isBreak ? (
                      <button
                        type="button"
                        onClick={() => resetGap(i)}
                        aria-label="Reset gap to auto"
                        title="Reset gap to auto"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#1B4D3E] dark:text-[#6BB68E] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    ) : <span />}
                  </div>
                )}
                <div className="grid grid-cols-[30px_minmax(0,1fr)_minmax(0,1fr)_60px_36px] gap-1.5 items-center">
                  <span className="text-xs font-mono font-bold tabular-nums text-[#1B4D3E] dark:text-[#6BB68E]">
                    P{pn}
                  </span>
                  <input
                    type="time"
                    aria-label={`Period ${pn} start`}
                    value={minToInput(r ? r.st : null)}
                    onChange={(e) => { const m = inputToMin(e.target.value); if (m != null) setRowStart(i, m); }}
                    className={`${compactTimeFieldCls} ${i > 0 && r?.gapManual && !isBreak ? editedCls : ''}`}
                  />
                  <input
                    type="time"
                    aria-label={`Period ${pn} end`}
                    value={minToInput(r ? r.en : null)}
                    onChange={(e) => { const m = inputToMin(e.target.value); if (m != null) setRowEnd(i, m); }}
                    className={`${compactTimeFieldCls} ${r?.durManual ? editedCls : ''}`}
                  />
                  {r ? (
                    <MinInput
                      value={r.dur}
                      min={1}
                      ariaLabel={`Period ${pn} length in minutes`}
                      className={r.durManual ? editedCls : ''}
                      onCommit={(v) => setRowDur(i, v)}
                    />
                  ) : (
                    <input type="text" disabled aria-label={`Period ${pn} length`} className={`${compactTimeFieldCls} text-center opacity-50`} />
                  )}
                  {manualRow ? (
                    <button
                      type="button"
                      onClick={() => resetRow(i)}
                      aria-label={`Reset period ${pn} to auto`}
                      title="Reset to auto"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#1B4D3E] dark:text-[#6BB68E] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  ) : <span />}
                </div>
              </React.Fragment>
            );
          })}
        </div>

        <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-3 leading-relaxed tabular-nums">
          Green border indicates a manual override; tap reset to restore auto-fill.
          {rows.length > 0 && (
            <> Day runs <strong className="font-mono text-[#1C1D1A] dark:text-[#ECEBE6]">{minToStr(rows[0].st)}</strong> to <strong className="font-mono text-[#1C1D1A] dark:text-[#ECEBE6]">{minToStr(rows[rows.length - 1].en)}</strong>.</>
          )}
        </p>
      </div>
    </div>
  );
};

function padTimes(times: PeriodTime[] | undefined, n: number): PeriodTime[] {
  return Array.from({ length: n }, (_, i) => ({
    start: times?.[i]?.start || '',
    end: times?.[i]?.end || ''
  }));
}

export const SchoolSetupView: React.FC<SchoolSetupViewProps> = ({ onNavigate }) => {
  const {
    data,
    updateData,
    saveScenario,
    loadScenario,
    deleteScenario,
    getScenarioNames,
    resetEverything,
    exportBackupJson,
    importBackupJson,
    collectTimetableIssues
  } = useTimetable();
  const toast = useToast();
  const { shareTextFile } = useShare();

  const [schoolName, setSchoolName] = useState(data.schoolName);
  const [academicYear, setAcademicYear] = useState(data.academicYear);
  const [printNote, setPrintNote] = useState(data.printNote);
  const [periodCount, setPeriodCount] = useState(data.periods.length);
  const [daysPerWeek, setDaysPerWeek] = useState(data.daysPerWeek);
  const [breakAfter, setBreakAfter] = useState(data.breakAfter);

  const [timingsTitle, setTimingsTitle] = useState(data.schoolTimingsTitle || 'SCHOOL TIMINGS');
  const [effectiveFrom, setEffectiveFrom] = useState(data.effectiveFromDate || '');
  const [timingTab, setTimingTab] = useState<'normal' | 'friday'>('normal');

  const [fridayEnabled, setFridayEnabled] = useState(data.fridayTimings?.enabled || false);
  const [fridayDayIdx, setFridayDayIdx] = useState(data.fridayTimings?.dayIndex ?? 4);
  const [fridayBreakAfter, setFridayBreakAfter] = useState(data.fridayTimings?.breakAfter || 0);
  const [fridayBreakLabel, setFridayBreakLabel] = useState(data.fridayTimings?.breakLabel || 'JUMMA BREAK');
  const [fridayNote, setFridayNote] = useState(data.fridayTimings?.note || '');

  const [scenarioNameInput, setScenarioNameInput] = useState('');
  const [selectedScenario, setSelectedScenario] = useState('');
  const scenarioNames = getScenarioNames();

  // Sync local form state whenever global data changes externally (Undo/Redo, Import, Scenario Load, Reset)
  useEffect(() => {
    setSchoolName(data.schoolName);
    setAcademicYear(data.academicYear);
    setPrintNote(data.printNote);
    setPeriodCount(data.periods.length);
    setDaysPerWeek(data.daysPerWeek);
    setBreakAfter(data.breakAfter);
    setTimingsTitle(data.schoolTimingsTitle || 'SCHOOL TIMINGS');
    setEffectiveFrom(data.effectiveFromDate || '');
    setFridayEnabled(data.fridayTimings?.enabled || false);
    setFridayDayIdx(data.fridayTimings?.dayIndex ?? 4);
    setFridayBreakAfter(data.fridayTimings?.breakAfter || 0);
    setFridayBreakLabel(data.fridayTimings?.breakLabel || 'JUMMA BREAK');
    setFridayNote(data.fridayTimings?.note || '');
  }, [
    data.schoolName,
    data.academicYear,
    data.printNote,
    data.periods.length,
    data.daysPerWeek,
    data.breakAfter,
    data.schoolTimingsTitle,
    data.effectiveFromDate,
    data.fridayTimings?.enabled,
    data.fridayTimings?.dayIndex,
    data.fridayTimings?.breakAfter,
    data.fridayTimings?.breakLabel,
    data.fridayTimings?.note
  ]);

  const specialDayName = data.days[fridayDayIdx] || 'Friday';

  const toggleAutoChain = (on: boolean) => {
    updateData(prev => ({ ...prev, autoChainTimes: on }));
  };

  // Storage usage indicator (native Android filesystem vs web ~5 MB browser quota)
  const isNativeApp = Capacitor.isNativePlatform();
  const [storageInfo, setStorageInfo] = useState<{ bytes: number; quotaBytes: number } | null>(null);
  const [nativeStorageInfo, setNativeStorageInfo] = useState<NativeStorageMetrics | null>(null);

  const formatStorageSize = (bytes: number): string => {
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  };

  const refreshStorageInfo = () => {
    if (isNativeApp) {
      let fallbackJson = '';
      try {
        fallbackJson = JSON.stringify(data);
      } catch {
        // ignore
      }
      void getNativeStorageMetrics(fallbackJson, getScenarioNames().length)
        .then(metrics => setNativeStorageInfo(metrics))
        .catch(() => setNativeStorageInfo(null));
      return;
    }
    try {
      let total = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const val = localStorage.getItem(key);
        if (val) {
          total += (key.length + val.length) * 2;
        }
      }
      const quotaBytes = 5 * 1024 * 1024;
      setStorageInfo({ bytes: total, quotaBytes });
    } catch {
      setStorageInfo(null);
    }
  };

  useEffect(() => {
    refreshStorageInfo();
  }, [data]);

  // Timetable validation state
  const [validationResults, setValidationResults] = useState<TimetableIssue[] | null>(null);
  const [validationOpen, setValidationOpen] = useState<boolean>(false);

  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    options: ConfirmDialogOptions;
    action?: (val?: string) => void;
  }>({
    isOpen: false,
    options: { message: '' }
  });

  /* ============================================================
     ACTIONS
     ============================================================ */

  const applyGeneralSetup = () => {
    updateData(prev => {
      let nextPeriods = [...prev.periods];
      if (periodCount !== prev.periods.length) {
        nextPeriods = Array.from({ length: periodCount }, (_, i) => i + 1);
      }
      const nextDays = DAY_NAMES.slice(0, daysPerWeek);

      const nextClasses = prev.classes.map(c => {
        const subs = [...c[3]];
        const teas = [...c[4]];
        const s2s = c[5] ? [...c[5]] : prev.periods.map(() => null);
        while (subs.length < periodCount) subs.push('');
        while (teas.length < periodCount) teas.push('');
        while (s2s.length < periodCount) s2s.push(null);
        const trimmedS2 = s2s.slice(0, periodCount).map(s => {
          if (!s) return null;
          const days = (s.days || []).filter(d => d < daysPerWeek);
          return { ...s, days };
        });
        return [c[0], c[1], c[2], subs.slice(0, periodCount), teas.slice(0, periodCount), trimmedS2] as typeof c;
      });

      const nextPeriodTimes = [...prev.periodTimes];
      while (nextPeriodTimes.length < periodCount) nextPeriodTimes.push({ start: '', end: '' });

      const nextFridayTimes = [...(prev.fridayTimings?.periodTimes || [])];
      while (nextFridayTimes.length < periodCount) nextFridayTimes.push({ start: '', end: '' });

      const clampedBreakAfter = breakAfter > periodCount ? 0 : breakAfter;
      const fridayBreak = prev.fridayTimings?.breakAfter ?? 0;
      const clampedFridayBreakAfter = fridayBreak > periodCount ? 0 : fridayBreak;

      return {
        ...prev,
        schoolName: schoolName.trim(),
        academicYear: academicYear.trim(),
        printNote: printNote.trim(),
        periods: nextPeriods,
        daysPerWeek,
        days: nextDays,
        breakAfter: clampedBreakAfter,
        classes: nextClasses,
        periodTimes: nextPeriodTimes.slice(0, periodCount),
        conflictExceptions: (prev.conflictExceptions || [])
          .filter(ex => ex.period < periodCount)
          .map(ex => ({ ...ex, days: ex.days.filter(d => d < daysPerWeek) }))
          .filter(ex => ex.days.length > 0),
        subjectConflictExceptions: (prev.subjectConflictExceptions || [])
          .map(ex => ({
            ...ex,
            periods: ex.periods.filter(p => p < periodCount),
            days: ex.days.filter(d => d < daysPerWeek)
          }))
          .filter(ex => ex.periods.length > 0 && ex.days.length > 0),
        fridayTimings: {
          ...prev.fridayTimings,
          breakAfter: clampedFridayBreakAfter,
          periodTimes: nextFridayTimes.slice(0, periodCount)
        }
      };
    });

    toast.success('School setup saved');
  };

  const handleSaveGeneralSetup = () => {
    const reducingPeriods = periodCount < data.periods.length;
    const reducingDays = daysPerWeek < data.daysPerWeek;

    if (reducingPeriods || reducingDays) {
      const reasons: string[] = [];
      if (reducingPeriods) {
        reasons.push(`Reducing to ${periodCount} periods will remove data in the dropped period slots.`);
      }
      if (reducingDays) {
        reasons.push(`Reducing to ${daysPerWeek} days will drop rotation day-masks beyond that range.`);
      }
      setConfirmState({
        isOpen: true,
        options: {
          title: reducingPeriods && reducingDays ? 'Reduce periods and days?' : reducingPeriods ? 'Reduce periods?' : 'Reduce days?',
          message: reasons.join('\n\n') + '\n\nContinue?',
          danger: true,
          confirmText: 'Yes, reduce'
        },
        action: applyGeneralSetup
      });
      return;
    }

    applyGeneralSetup();
  };

  const handleSaveTimings = () => {
    updateData(prev => ({
      ...prev,
      schoolTimingsTitle: timingsTitle.trim(),
      effectiveFromDate: effectiveFrom.trim()
    }));
    toast.success('Timings configuration saved');
  };

  const handleSaveFridayTimings = () => {
    updateData(prev => ({
      ...prev,
      fridayTimings: {
        ...prev.fridayTimings,
        enabled: fridayEnabled,
        dayIndex: fridayDayIdx,
        breakAfter: fridayBreakAfter,
        breakLabel: fridayBreakLabel.trim(),
        note: fridayNote.trim()
      }
    }));
    toast.success(`${specialDayName} timings saved`);
  };

  const handleCheckTimetable = () => {
    const issues = collectTimetableIssues();
    setValidationResults(issues);
    setValidationOpen(true);
    window.setTimeout(() => {
      const el = document.getElementById('validationResultsPanel');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  const handleJumpToEditor = (issue: TimetableIssue) => {
    if (!onNavigate) return;
    if (issue.kind.toLowerCase() === 'conflict' && issue.period !== undefined && issue.teacher) {
      onNavigate('editor', { period: issue.period, teacher: issue.teacher });
    } else if (issue.kind.toLowerCase() === 'subjectrepeat' && issue.period !== undefined && issue.className) {
      onNavigate('editor', { period: issue.period, className: issue.className });
    } else {
      onNavigate('editor');
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 500 * 1024) {
      toast.error('Image is larger than 500 KB. Please choose a smaller logo.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      const img = new Image();
      img.onload = () => {
        try {
          const MAX_DIM = 400;
          let w = img.width;
          let h = img.height;
          if (w > MAX_DIM || h > MAX_DIM) {
            const scale = MAX_DIM / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas not available');

          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);

          let dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          if (dataUrl.length > 250 * 1024) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.70);
          }
          if (dataUrl.length > 250 * 1024) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.55);
          }

          const kb = Math.round(dataUrl.length / 1024);
          if (kb > 350) {
            toast.error(`Logo is still ${kb} KB after compression. Please choose a simpler image.`);
            return;
          }

          updateData(prev => ({ ...prev, schoolLogo: dataUrl }));
          toast.success(`Logo saved (${w}×${h}, ~${kb} KB)`);
        } catch (err) {
          toast.error('Could not process image: ' + (err as Error).message);
        }
      };
      img.onerror = () => toast.error('Could not load image. It may be corrupted.');
      img.src = result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRemoveLogo = () => {
    setConfirmState({
      isOpen: true,
      options: {
        title: 'Remove school logo?',
        message: 'The logo will be removed from all printed timetables and exports.',
        danger: true,
        confirmText: 'Remove'
      },
      action: () => {
        updateData(prev => ({ ...prev, schoolLogo: '' }));
        toast.info('School logo removed');
      }
    });
  };

  const buildBackupData = (): { json: string; stamp: string; jsonFileName: string; txtFileName: string } => {
    const json = exportBackupJson();
    const stamp = new Date().toISOString().slice(0, 10);
    return {
      json,
      stamp,
      jsonFileName: `TimetableGrid-backup-${stamp}.json`,
      txtFileName: `TimetableGrid-backup-${stamp}.txt`
    };
  };

  const handleExportBackup = async () => {
    const { json, jsonFileName } = buildBackupData();
    const blob = new Blob([json], { type: 'application/json' });
    const title = `TimetableGrid Backup (${data.schoolName || 'School'})`;
    try {
      const outcome = await triggerBlobDownload(blob, jsonFileName, {
        mimeType: 'application/json',
        title
      });
      if (outcome.kind === 'android-saved') {
        toast.success(`Saved to ${outcome.saved.displayPath}`, 5500, {
          label: 'Share',
          onClick: () => {
            void shareSavedDownload(outcome.saved, title);
          }
        });
      } else if (outcome.kind === 'web-downloaded') {
        toast.success(`Saved ${jsonFileName}`);
      } else if (outcome.kind === 'native-shared') {
        toast.success(`Backup ready (${jsonFileName})`);
      }
    } catch (err) {
      console.error('Backup export failed:', err);
      toast.error('Could not export backup file.');
    }
  };

  const handleShareBackup = async () => {
    const { json, txtFileName } = buildBackupData();
    const school = data.schoolName || 'School';
    await shareTextFile({
      title: `TimetableGrid Backup — ${school}`,
      subtitle: `Backup of "${school}" timetable (${new Date().toLocaleDateString()}). Shared as .txt for Android compatibility.`,
      text: json,
      fileName: txtFileName,
      mimeType: 'text/plain',
      whatsappText: json
    });
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      setConfirmState({
        isOpen: true,
        options: {
          title: 'Import Backup File?',
          message: 'This will overwrite your current timetable data with the imported file.',
          danger: true,
          confirmText: 'Import & Overwrite'
        },
        action: () => {
          const success = importBackupJson(content);
          if (success) {
            toast.success('Backup imported successfully');
          } else {
            toast.error('Invalid backup file format');
          }
        }
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSaveScenario = () => {
    const name = scenarioNameInput.trim();
    if (!name) {
      toast.error('Enter a scenario name (e.g. Ramadan, Exams, Winter).');
      return;
    }
    saveScenario(name);
    setScenarioNameInput('');
    toast.success(`Scenario "${name}" saved`);
  };

  const handleLoadScenario = () => {
    if (!selectedScenario) return;
    setConfirmState({
      isOpen: true,
      options: {
        title: `Load Scenario "${selectedScenario}"?`,
        message: 'This will replace your currently active timetable with this saved scenario.',
        confirmText: 'Load Scenario'
      },
      action: () => {
        loadScenario(selectedScenario);
        toast.success(`Loaded "${selectedScenario}"`);
      }
    });
  };

  const handleDeleteScenario = () => {
    if (!selectedScenario) return;
    setConfirmState({
      isOpen: true,
      options: {
        title: `Delete Scenario "${selectedScenario}"?`,
        message: 'This cannot be undone.',
        danger: true,
        confirmText: 'Delete'
      },
      action: () => {
        const name = selectedScenario;
        deleteScenario(name);
        setSelectedScenario('');
        toast.info(`Deleted scenario "${name}"`);
      }
    });
  };

  const handleResetEverything = () => {
    setConfirmState({
      isOpen: true,
      options: {
        title: 'Reset Everything to Defaults?',
        message: 'This will permanently wipe all classes, teachers, periods, and schedules. This cannot be undone.',
        danger: true,
        confirmText: 'Wipe & Reset'
      },
      action: () => {
        resetEverything();
        toast.info('Reset to default timetable');
      }
    });
  };

  const errors = validationResults?.filter(x => x.level === 'error') || [];
  const subjectRepeats = validationResults?.filter(x => x.kind.toLowerCase() === 'subjectrepeat') || [];
  const warns = validationResults?.filter(x => x.level === 'warn' && x.kind.toLowerCase() !== 'subjectrepeat') || [];
  const infos = validationResults?.filter(x => x.level === 'info') || [];

  const totalWarns = warns.length + subjectRepeats.length;
  const validationSummary = validationResults ? (
    errors.length ? `${errors.length} error(s)` :
    totalWarns ? `${totalWarns} warning(s)` :
    'All clean'
  ) : '';

  const renderIssueList = (list: TimetableIssue[], tone: 'error' | 'warn' | 'repeat' | 'info') => {
    const textCls =
      tone === 'error'
        ? 'text-[#991B1B] dark:text-[#FCA5A5]'
        : tone === 'repeat'
        ? 'text-[#3730A3] dark:text-[#A5B4FC]'
        : tone === 'warn'
        ? 'text-[#92400E] dark:text-[#FBBF24]'
        : 'text-[#1E4D6B] dark:text-[#7DD3FC]';

    return (
      <ul className="space-y-1.5 mt-2">
        {list.map((x, i) => {
          const canFixConflict = x.kind.toLowerCase() === 'conflict' && x.period !== undefined && x.teacher && onNavigate;
          const canFixRepeat = x.kind.toLowerCase() === 'subjectrepeat' && x.period !== undefined && x.className && onNavigate;
          return (
            <li
              key={i}
              className="flex items-center justify-between gap-2 text-xs py-2 px-3 rounded-xl bg-white dark:bg-[#1A1C19] border border-[#E2DFD7] dark:border-[#2D302A]"
            >
              <span className={`flex-1 leading-relaxed ${textCls}`}>{x.text}</span>
              {(canFixConflict || canFixRepeat) && (
                <button
                  type="button"
                  onClick={() => handleJumpToEditor(x)}
                  className={`shrink-0 min-h-[36px] inline-flex items-center gap-1 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    canFixRepeat
                      ? 'bg-[#3730A3] hover:bg-[#312E81] dark:bg-[#818CF8] dark:hover:bg-[#A5B4FC] text-white dark:text-[#0F1226]'
                      : 'bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610]'
                  }`}
                >
                  <span>Fix</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  const validationPanel = validationResults ? (
    <div
      id="validationResultsPanel"
      className="mt-5 rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden bg-[#F6F5F1] dark:bg-[#151714]"
    >
      <button
        type="button"
        onClick={() => setValidationOpen(o => !o)}
        className="w-full min-h-[48px] flex items-center justify-between gap-2 px-4 py-3 bg-white dark:bg-[#1A1C19] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] transition-colors text-left cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
          <span className="text-xs font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tabular-nums">
            Timetable Check · {validationSummary}
          </span>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-[#7C7A72] transition-transform ${validationOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {validationOpen && (
        <div className="p-4 border-t border-[#E2DFD7] dark:border-[#2D302A] space-y-4">
          {errors.length === 0 && warns.length === 0 && subjectRepeats.length === 0 && infos.length === 0 && (
            <div className="text-xs text-[#1B4D3E] dark:text-[#6BB68E] font-semibold py-1">
              Timetable is clean — no conflicts, repeated subjects, or missing assignments found.
            </div>
          )}

          {errors.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#991B1B] dark:text-[#FCA5A5] tabular-nums">
                Errors ({errors.length})
              </div>
              {renderIssueList(errors, 'error')}
            </div>
          )}

          {warns.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#92400E] dark:text-[#FBBF24] tabular-nums">
                Teacher Conflicts ({warns.length})
              </div>
              {renderIssueList(warns, 'warn')}
            </div>
          )}

          {subjectRepeats.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#3730A3] dark:text-[#A5B4FC] tabular-nums">
                Repeated Subjects ({subjectRepeats.length})
              </div>
              {renderIssueList(subjectRepeats, 'repeat')}
            </div>
          )}

          {infos.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#1E4D6B] dark:text-[#7DD3FC] tabular-nums">
                Notes ({infos.length})
              </div>
              {renderIssueList(infos, 'info')}
            </div>
          )}
        </div>
      )}
    </div>
  ) : null;

  const labelCls = 'block text-[11px] font-bold text-[#7C7A72] dark:text-[#82817A] uppercase tracking-wider mb-1.5';

  return (
    <div className="space-y-5 max-w-4xl">
      {/* ---------------- GENERAL SETUP ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-6 border border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="pb-4 mb-5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
            <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              School Setup &amp; Calendar
            </h2>
          </div>
          <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
            Institutional profile and core schedule structure
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>School Name *</label>
            <input
              type="text"
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              className={fieldCls}
            />
          </div>

          <div>
            <label className={labelCls}>Academic Year / Session</label>
            <input
              type="text"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              placeholder="e.g. 2026-2027"
              className={fieldCls}
            />
            <label className="min-h-[40px] inline-flex items-center gap-2 mt-1 text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] cursor-pointer">
              <input
                type="checkbox"
                checked={data.printAcademicYear !== false}
                onChange={(e) => updateData(prev => ({ ...prev, printAcademicYear: e.target.checked }))}
                className="w-4 h-4 accent-[#1B4D3E] dark:accent-[#4E9670] cursor-pointer"
              />
              <span>Show in print and exports</span>
            </label>
          </div>

          <div>
            <label className={labelCls}>Print Subtitle / Headmaster</label>
            <input
              type="text"
              value={printNote}
              onChange={(e) => setPrintNote(e.target.value)}
              placeholder="e.g. Principal: Name Surname"
              className={fieldCls}
            />
          </div>

          <div>
            <label className={labelCls}>Days Per Week</label>
            <select
              value={daysPerWeek}
              onChange={(e) => setDaysPerWeek(Number(e.target.value))}
              className={fieldCls}
            >
              {[4, 5, 6, 7].map(n => (
                <option key={n} value={n}>
                  {n} Days ({DAY_NAMES.slice(0, n).map(d => d.slice(0, 3)).join(', ')})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className={labelCls}>Teacher Period Load</label>
            <select
              value={data.periodsDisplay || 'day'}
              onChange={(e) => {
                const v = e.target.value as PeriodsDisplay;
                updateData(prev => ({ ...prev, periodsDisplay: v }), true);
              }}
              className={fieldCls}
            >
              <option value="day">Daily (Periods/Day — Default)</option>
              <option value="week">Weekly (Periods/Week)</option>
              <option value="month">Monthly (Periods/Month · 4 weeks)</option>
            </select>
          </div>

          <div>
            <label className={labelCls}>Number of Periods</label>
            <select
              value={periodCount}
              onChange={(e) => setPeriodCount(Number(e.target.value))}
              className={fieldCls}
            >
              {[5, 6, 7, 8, 9, 10].map(n => (
                <option key={n} value={n}>{n} Periods</option>
              ))}
            </select>
          </div>

          <div>
            <label className={labelCls}>Break / Recess Position</label>
            <select
              value={breakAfter}
              onChange={(e) => setBreakAfter(Number(e.target.value))}
              className={fieldCls}
            >
              <option value="0">No Break</option>
              {data.periods.map(p => (
                <option key={p} value={p}>After Period {p}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-[#E2DFD7] dark:border-[#2D302A] flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            onClick={handleCheckTimetable}
            className="min-h-[44px] px-4 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
            <span>Check Timetable</span>
          </button>
          <button
            type="button"
            onClick={handleSaveGeneralSetup}
            className="min-h-[44px] px-5 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            Save General Setup
          </button>
        </div>

        {validationPanel}
      </section>

      {/* ---------------- SCHOOL LOGO ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-6 border border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="pb-4 mb-5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
            <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              School Crest / Logo
            </h2>
          </div>
          <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
            Appears on printed timetables and PNG exports
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-4">
          <div className="w-24 h-24 rounded-xl bg-[#F6F5F1] dark:bg-[#222520] border border-dashed border-[#CFCBC0] dark:border-[#3A3E36] flex items-center justify-center overflow-hidden shrink-0">
            {data.schoolLogo ? (
              <img src={data.schoolLogo} alt="School Crest" className="max-w-full max-h-full object-contain" />
            ) : (
              <span className="text-xs text-[#7C7A72] dark:text-[#82817A] text-center px-2">No logo</span>
            )}
          </div>

          <div className="flex-1 space-y-3 text-center sm:text-left">
            <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed">
              Upload a PNG or JPG emblem. It is automatically resized to fit 400×400 px and compressed for offline storage.
            </p>
            <div className="flex flex-wrap gap-2 justify-center sm:justify-start">
              <label className="min-h-[44px] px-4 inline-flex items-center justify-center bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold cursor-pointer transition-colors">
                <span>Choose Image...</span>
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </label>

              {data.schoolLogo && (
                <button
                  type="button"
                  onClick={handleRemoveLogo}
                  className="min-h-[44px] px-4 bg-[#FDF2F2] hover:bg-[#FDE8E8] dark:bg-[#2A1818] dark:hover:bg-[#382020] border border-[#FECACA] dark:border-[#5C2323] text-[#991B1B] dark:text-[#FCA5A5] rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Remove Logo
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- SCHOOL TIMINGS ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-6 border border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="pb-4 mb-5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
            <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              School Timings
            </h2>
          </div>
          <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
            Set the first period and length to auto-fill the rest; override individual periods as needed.
          </p>
        </div>

        {/* Normal / Special Day switch */}
        <div className="flex gap-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl p-1 mb-4">
          <button
            type="button"
            onClick={() => setTimingTab('normal')}
            className={`flex-1 min-h-[40px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              timingTab === 'normal'
                ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610]'
                : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
            }`}
          >
            Normal days
          </button>
          <button
            type="button"
            onClick={() => setTimingTab('friday')}
            className={`flex-1 min-h-[40px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              timingTab === 'friday'
                ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610]'
                : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
            }`}
          >
            {specialDayName}
          </button>
        </div>

        {timingTab === 'normal' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Timings Sheet Title</label>
                <input
                  type="text"
                  value={timingsTitle}
                  onChange={(e) => setTimingsTitle(e.target.value)}
                  className={fieldCls}
                />
              </div>
              <div>
                <label className={labelCls}>Effective Date (w.e.f.)</label>
                <input
                  type="text"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  placeholder="e.g. 01/09/2026"
                  className={fieldCls}
                />
              </div>
            </div>

            <ScheduleEditor
              key="normal-grid"
              periodNums={data.periods}
              times={padTimes(data.periodTimes, data.periods.length)}
              breakAfterValue={data.breakAfter || 0}
              zeroMeans={0}
              zeroLabel="No break"
              breakLabel="Break"
              assembly={data.assemblyTime || { start: '', end: '' }}
              chain={!!data.autoChainTimes}
              onBreakAfterChange={(n) => {
                setBreakAfter(n);
                updateData(prev => ({ ...prev, breakAfter: n }), true);
              }}
              onTimesChange={(t, a) => updateData(prev => ({ ...prev, periodTimes: t, ...(a ? { assemblyTime: a } : {}) }), true)}
              onAssemblyChange={(a) => updateData(prev => ({ ...prev, assemblyTime: a }), true)}
              onChainChange={toggleAutoChain}
            />

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleSaveTimings}
                className="min-h-[44px] px-5 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Save Timings
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Designated Day</label>
                <select
                  value={fridayDayIdx}
                  onChange={(e) => setFridayDayIdx(Number(e.target.value))}
                  className={fieldCls}
                >
                  {data.days.map((d, i) => (
                    <option key={d} value={i}>{d}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>Break Label</label>
                <input
                  type="text"
                  value={fridayBreakLabel}
                  onChange={(e) => setFridayBreakLabel(e.target.value)}
                  placeholder="e.g. JUMMA BREAK"
                  className={fieldCls}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={labelCls}>Notice Note</label>
                <input
                  type="text"
                  value={fridayNote}
                  onChange={(e) => setFridayNote(e.target.value)}
                  placeholder="e.g. Jumma prayer 12:30 – 1:15"
                  className={fieldCls}
                />
              </div>
            </div>

            <label className="min-h-[44px] inline-flex items-center gap-2.5 text-xs font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] cursor-pointer">
              <input
                type="checkbox"
                checked={fridayEnabled}
                onChange={(e) => setFridayEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#1B4D3E] dark:accent-[#4E9670] cursor-pointer"
              />
              <span>Print on its own page (unchecked merges into main sheet)</span>
            </label>

            <button
              type="button"
              onClick={() => {
                updateData(prev => ({
                  ...prev,
                  fridayTimings: {
                    ...prev.fridayTimings,
                    periodTimes: padTimes(prev.periodTimes, prev.periods.length).map(t => ({ start: t.start, end: t.end })),
                    assemblyTime: { ...prev.assemblyTime }
                  }
                }));
                toast.info('Normal-day times copied. Edit only the periods that differ.');
              }}
              className="w-full min-h-[44px] px-4 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Copy normal-day times here
            </button>

            <ScheduleEditor
              key="friday-grid"
              periodNums={data.periods}
              times={padTimes(data.fridayTimings?.periodTimes, data.periods.length)}
              breakAfterValue={fridayBreakAfter}
              zeroMeans={data.breakAfter || 0}
              zeroLabel="Same as normal days"
              breakLabel={fridayBreakLabel.trim() || 'Break'}
              assembly={data.fridayTimings?.assemblyTime || { start: '', end: '' }}
              chain={!!data.autoChainTimes}
              onBreakAfterChange={(n) => {
                setFridayBreakAfter(n);
                updateData(prev => ({ ...prev, fridayTimings: { ...prev.fridayTimings, breakAfter: n } }), true);
              }}
              onTimesChange={(t, a) => updateData(prev => ({ ...prev, fridayTimings: { ...prev.fridayTimings, periodTimes: t, ...(a ? { assemblyTime: a } : {}) } }), true)}
              onAssemblyChange={(a) => updateData(prev => ({ ...prev, fridayTimings: { ...prev.fridayTimings, assemblyTime: a } }), true)}
              onChainChange={toggleAutoChain}
            />

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleSaveFridayTimings}
                className="min-h-[44px] px-5 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Save {specialDayName} Timings
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ---------------- SCENARIOS ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-6 border border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="pb-4 mb-5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
            <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              Timetable Scenarios
            </h2>
          </div>
          <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
            Save and switch between Ramadan, Examination, and Regular term schedules
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className={labelCls}>Save Current as Scenario</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={scenarioNameInput}
                onChange={(e) => setScenarioNameInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleSaveScenario(); }}
                placeholder="e.g. Ramadan Timings"
                className={`${fieldCls} flex-1`}
              />
              <button
                type="button"
                onClick={handleSaveScenario}
                className="min-h-[44px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] rounded-xl text-xs font-semibold shrink-0 cursor-pointer transition-colors"
              >
                Save
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className={labelCls}>Load / Manage Scenario</label>
            <div className="flex gap-2">
              <select
                value={selectedScenario}
                onChange={(e) => setSelectedScenario(e.target.value)}
                className={`${fieldCls} flex-1`}
              >
                <option value="">— Select Scenario —</option>
                {scenarioNames.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleLoadScenario}
                disabled={!selectedScenario}
                className="min-h-[44px] px-4 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
              >
                Load
              </button>
              <button
                type="button"
                onClick={handleDeleteScenario}
                disabled={!selectedScenario}
                aria-label="Delete selected scenario"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#991B1B] dark:text-[#FCA5A5] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1818] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl disabled:opacity-40 cursor-pointer transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- DEVICE / APP STORAGE ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-6 border border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="pb-4 mb-5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
            <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              {isNativeApp ? 'App Storage' : 'Device Storage'}
            </h2>
          </div>
          <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
            {isNativeApp
              ? 'Offline app data stored directly on your device'
              : 'Local browser storage used by TimetableGrid (~5 MB browser quota)'}
          </p>
        </div>

        {isNativeApp ? (
          nativeStorageInfo ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2 font-mono tabular-nums">
                <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D]">
                  <span className="font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
                    {formatStorageSize(nativeStorageInfo.usedBytes)}
                  </span>
                  <span> used by TimetableGrid</span>
                </div>
                <div className="text-xs font-bold text-[#1B4D3E] dark:text-[#6BB68E]">
                  {nativeStorageInfo.deviceAvailableBytes !== null
                    ? `${formatStorageSize(nativeStorageInfo.deviceAvailableBytes)} free`
                    : 'Device storage'}
                </div>
              </div>

              <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed">
                Saved directly to Android app storage (no 5 MB browser cap)
                {nativeStorageInfo.scenarioCount > 0
                  ? ` · ${nativeStorageInfo.scenarioCount} saved ${nativeStorageInfo.scenarioCount === 1 ? 'scenario' : 'scenarios'}`
                  : ''}
                .
              </p>

              <div className="flex flex-wrap gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => { refreshStorageInfo(); toast.info('Storage usage refreshed'); }}
                  className="min-h-[44px] px-4 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Refresh
                </button>
              </div>
            </>
          ) : (
            <div className="text-xs text-[#7C7A72] dark:text-[#82817A]">
              Measuring app storage…
            </div>
          )
        ) : storageInfo ? (() => {
          const usedKB = Math.round(storageInfo.bytes / 1024);
          const quotaKB = Math.round(storageInfo.quotaBytes / 1024);
          const pct = Math.min(100, (storageInfo.bytes / storageInfo.quotaBytes) * 100);
          const pctInt = Math.round(pct);

          const barColor =
            pct >= 90 ? 'bg-[#B91C1C] dark:bg-[#EF4444]' :
            pct >= 70 ? 'bg-[#D97706] dark:bg-[#F59E0B]' :
            'bg-[#1B4D3E] dark:bg-[#4E9670]';

          const warning =
            pct >= 90 ? 'Storage is nearly full. Save a backup and remove old scenarios.' :
            pct >= 70 ? 'Storage is filling up. Consider downloading a backup soon.' :
            null;

          return (
            <>
              <div className="flex items-baseline justify-between mb-2 font-mono tabular-nums">
                <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D]">
                  <span className="font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">{usedKB} KB</span>
                  <span> / ~{quotaKB} KB used</span>
                </div>
                <div className={`text-sm font-bold ${
                  pct >= 90 ? 'text-[#991B1B] dark:text-[#FCA5A5]' :
                  pct >= 70 ? 'text-[#92400E] dark:text-[#FBBF24]' :
                  'text-[#1B4D3E] dark:text-[#6BB68E]'
                }`}>
                  {pctInt}%
                </div>
              </div>

              <div className="w-full h-2 bg-[#EFECE5] dark:bg-[#222520] rounded-full overflow-hidden">
                <div
                  className={`h-full ${barColor} transition-all duration-500`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              {warning && (
                <div className={`mt-3 p-3 rounded-xl text-xs font-medium leading-relaxed border ${
                  pct >= 90
                    ? 'bg-[#FDF2F2] dark:bg-[#2A1818] border-[#FECACA] dark:border-[#5C2323] text-[#991B1B] dark:text-[#FCA5A5]'
                    : 'bg-[#FEF9EB] dark:bg-[#292214] border-[#FDE68A] dark:border-[#6B4B16] text-[#92400E] dark:text-[#FBBF24]'
                }`}>
                  {warning}
                </div>
              )}

              <div className="flex flex-wrap gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => { refreshStorageInfo(); toast.info('Storage usage refreshed'); }}
                  className="min-h-[44px] px-4 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Refresh
                </button>
              </div>
            </>
          );
        })() : (
          <div className="text-xs text-[#7C7A72] dark:text-[#82817A]">
            Storage info unavailable in this browser.
          </div>
        )}
      </section>

      {/* ---------------- BACKUP & RESTORE ---------------- */}
      <section className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-6 border border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="pb-4 mb-5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="flex items-center gap-2">
            <Save className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" />
            <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              Offline Backup &amp; Restore
            </h2>
          </div>
          <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5">
            Save or transfer your complete timetable across phones and computers
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={handleExportBackup}
            className="min-h-[46px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Download (.json)</span>
          </button>

          <button
            type="button"
            onClick={handleShareBackup}
            className="min-h-[46px] px-4 bg-[#E6F0EC] hover:bg-[#D7E8E1] dark:bg-[#192C23] dark:hover:bg-[#213B2F] border border-[#C6DDD3] dark:border-[#264234] text-[#1B4D3E] dark:text-[#6BB68E] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            title="Share the backup file via WhatsApp, Gmail, Drive, or Telegram"
          >
            <Share2 className="w-4 h-4 shrink-0" />
            <span>Share (.txt / WhatsApp)</span>
          </button>

          <label className="min-h-[46px] px-4 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2B2E28] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors">
            <Upload className="w-4 h-4 shrink-0" />
            <span>Restore Backup...</span>
            <input type="file" accept=".json,application/json,.txt,text/plain" onChange={handleImportBackup} className="hidden" />
          </label>
        </div>

        <p className="mt-3 text-xs text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed">
          Shared backups use a <strong className="font-mono text-[#1C1D1A] dark:text-[#ECEBE6]">.txt</strong> extension so Android's share sheet accepts them without blocking. Both <strong className="font-mono text-[#1C1D1A] dark:text-[#ECEBE6]">.json</strong> and <strong className="font-mono text-[#1C1D1A] dark:text-[#ECEBE6]">.txt</strong> files restore directly.
        </p>
      </section>

      {/* ---------------- DANGER ZONE ---------------- */}
      <section className="bg-[#FDF2F2] dark:bg-[#2A1818] rounded-2xl p-4 sm:p-6 border border-[#FECACA] dark:border-[#5C2323]">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#991B1B] dark:text-[#FCA5A5] shrink-0 mt-0.5" />
          <div className="flex-1">
            <h3 className="text-sm font-bold text-[#991B1B] dark:text-[#FCA5A5]">
              Danger Zone · Reset All Timetables
            </h3>
            <p className="text-xs text-[#991B1B]/90 dark:text-[#FCA5A5]/90 mt-1 leading-relaxed">
              Permanently clears all classes, teachers, periods, and schedules back to defaults. Export a backup first if you need this data.
            </p>
            <button
              type="button"
              onClick={handleResetEverything}
              className="mt-3 min-h-[44px] px-4 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Reset Everything to Defaults
            </button>
          </div>
        </div>
      </section>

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