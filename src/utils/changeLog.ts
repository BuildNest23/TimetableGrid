import { TimetableData, ClassItem, DAY_NAMES } from '../types/timetable';

/**
 * Change log + undo history.
 *
 * Every edit is stored as a small "patch" (only the parts that changed, with their
 * value before and after) plus a human readable description. The list is saved in
 * localStorage, so Undo / Redo and the "Recent changes" window survive a refresh.
 */

export interface ChangeRow {
  label: string;
  before: string;
  after: string;
}

interface PatchPart {
  b: unknown; // value before
  a: unknown; // value after
}

export interface Patch {
  /** top-level fields that changed (except single class edits) */
  keys: Record<string, PatchPart>;
  /** classes edited in place, by index */
  cls?: Record<string, PatchPart>;
}

export interface HistoryEntry {
  id: string;
  ts: number;
  tag: string;
  where: string;
  rows: ChangeRow[];
  /** number of extra changes not listed in `rows` */
  more: number;
  patch: Patch;
  /** set when this entry selectively reverted an earlier entry */
  revertsId?: string;
  /** set when this entry selectively re-applied an earlier reverted entry */
  reappliesId?: string;
}

export interface SelectiveConflict {
  label: string;
  current: string;
  target: string;
}

export interface SelectivePatchResult {
  status: 'clean' | 'conflict' | 'noop';
  conflicts: SelectiveConflict[];
  nextData: TimetableData;
}

export interface HistoryState {
  undo: HistoryEntry[]; // oldest -> newest
  redo: HistoryEntry[]; // undone entries; the LAST one is the next to redo
}

export const EMPTY_HISTORY: HistoryState = { undo: [], redo: [] };
/** Most changes kept, and how long they are kept */
export const MAX_HISTORY = 200;
export const HISTORY_DAYS = 30;
const HISTORY_KEY = 'utHistory';
const MAX_ROWS = 30;

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Small fast string hash, used to check the saved history still matches the saved data. */
export function hashString(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${h}:${s.length}`;
}

// ---------------------------------------------------------------- diff / apply

/** Returns what changed between two data versions, or null when nothing did. */
export function diffData(prev: TimetableData, next: TimetableData): Patch | null {
  const patch: Patch = { keys: {} };
  const p = prev as unknown as Record<string, unknown>;
  const n = next as unknown as Record<string, unknown>;
  const allKeys = new Set([...Object.keys(p), ...Object.keys(n)]);

  allKeys.forEach(k => {
    if (k === 'classes') return;
    if (!eq(p[k], n[k])) patch.keys[k] = { b: p[k], a: n[k] };
  });

  const pc = prev.classes || [];
  const nc = next.classes || [];
  const sameShape = pc.length === nc.length && pc.every((c, i) => c[0] === nc[i][0]);
  if (sameShape) {
    pc.forEach((c, i) => {
      if (!eq(c, nc[i])) {
        if (!patch.cls) patch.cls = {};
        patch.cls[String(i)] = { b: c, a: nc[i] };
      }
    });
  } else if (!eq(pc, nc)) {
    patch.keys.classes = { b: pc, a: nc };
  }

  if (!Object.keys(patch.keys).length && !patch.cls) return null;
  // detach from live state objects
  return JSON.parse(JSON.stringify(patch)) as Patch;
}

/** Applies a patch in one direction: 'b' = go back (undo), 'a' = go forward (redo). */
export function applyPatch(data: TimetableData, patch: Patch, dir: 'b' | 'a'): TimetableData {
  const out = { ...data } as unknown as Record<string, unknown>;
  Object.keys(patch.keys).forEach(k => {
    const v = patch.keys[k][dir];
    if (v === undefined) delete out[k];
    else out[k] = v;
  });
  if (patch.cls) {
    const list = ((out.classes as ClassItem[]) || []).slice();
    Object.keys(patch.cls).forEach(idx => {
      const i = Number(idx);
      if (i >= 0 && i < list.length) list[i] = patch.cls![idx][dir] as ClassItem;
    });
    out.classes = list;
  }
  return out as unknown as TimetableData;
}

function deepClone<T>(v: T): T {
  return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T);
}

function formatMapSubValue(key: string, val: unknown): string {
  if (val === undefined || val === null) return '(none)';
  if (key === 'teacherInfo') {
    const info = val as { qual?: string; rank?: string; desig?: string };
    return [info.qual, info.rank, info.desig].filter(Boolean).join(' · ') || '(empty)';
  }
  if (key === 'teacherLeaves') {
    const list = (val as string[]) || [];
    return list.length ? list.join(', ') : '(none)';
  }
  if (key === 'substituteBoards') {
    const sb = val as { absent?: string[]; assigned?: Record<string, Record<string, string>> };
    const covered = Object.values(sb.assigned || {}).reduce((n, o) => n + Object.keys(o).length, 0);
    return `${(sb.absent || []).length} absent, ${covered} covered`;
  }
  return short(val);
}

function resizeClassItem(cls: ClassItem, periodsLen: number): ClassItem {
  const subs = (cls[3] || []).slice(0, periodsLen);
  const teas = (cls[4] || []).slice(0, periodsLen);
  const s2s = (cls[5] || []).slice(0, periodsLen).map(s => (s ? deepClone(s) : null));
  while (subs.length < periodsLen) subs.push('');
  while (teas.length < periodsLen) teas.push('');
  while (s2s.length < periodsLen) s2s.push(null);
  return [cls[0], cls[1], cls[2], subs, teas, s2s];
}

/**
 * Granular selective undo ('b') or redo ('a') engine.
 * Diffs only the exact cells, dictionary keys, list items, or scalar settings
 * touched by `patch`, preserves all unrelated newer edits, and reports any
 * overlapping newer changes as human-readable conflicts before overwriting.
 */
export function analyzeSelectivePatch(
  current: TimetableData,
  patch: Patch,
  dir: 'b' | 'a'
): SelectivePatchResult {
  const out = deepClone(current) as unknown as Record<string, unknown>;
  const conflicts: SelectiveConflict[] = [];
  let changed = false;

  const expectedKey: 'a' | 'b' = dir === 'b' ? 'a' : 'b';
  const targetKey: 'a' | 'b' = dir;

  // 1. Handle top-level keys
  const keys = Object.keys(patch.keys || {});
  keys.forEach(k => {
    const part = patch.keys[k];
    const expected = part[expectedKey];
    const target = part[targetKey];
    if (eq(expected, target)) return;

    // 1a. Keyed dictionary maps: diff sub-keys individually
    if (k === 'teacherInfo' || k === 'teacherLeaves' || k === 'substituteBoards') {
      const expMap = (expected || {}) as Record<string, unknown>;
      const tgtMap = (target || {}) as Record<string, unknown>;
      const curMap = { ...((out[k] || {}) as Record<string, unknown>) };
      const subKeys = new Set([...Object.keys(expMap), ...Object.keys(tgtMap)]);

      subKeys.forEach(sk => {
        if (eq(expMap[sk], tgtMap[sk])) return;
        const curVal = curMap[sk];
        if (eq(curVal, tgtMap[sk])) return;
        if (!eq(curVal, expMap[sk])) {
          const prefix =
            k === 'teacherInfo' ? 'Teacher details' : k === 'teacherLeaves' ? 'Leave' : 'Substitute board';
          conflicts.push({
            label: `${prefix} · ${sk}`,
            current: formatMapSubValue(k, curVal),
            target: formatMapSubValue(k, tgtMap[sk])
          });
        }
        if (tgtMap[sk] === undefined) delete curMap[sk];
        else curMap[sk] = deepClone(tgtMap[sk]);
        changed = true;
      });
      out[k] = curMap;
      return;
    }

    // 1b. Long leaves: diff by leave ID
    if (k === 'longLeaves') {
      type LL = { id: string; teacher: string; from: string; to: string; reason: string };
      const expList = (expected as LL[]) || [];
      const tgtList = (target as LL[]) || [];
      let curList = ((out[k] as LL[]) || []).map(x => deepClone(x));
      const fmtLL = (l?: LL) => (l ? `${l.from} → ${l.to || 'open'}` : '(none)');

      const expById = new Map(expList.map(l => [l.id, l]));
      const tgtById = new Map(tgtList.map(l => [l.id, l]));
      const allIds = new Set([...expById.keys(), ...tgtById.keys()]);

      allIds.forEach(id => {
        const expItem = expById.get(id);
        const tgtItem = tgtById.get(id);
        if (eq(expItem, tgtItem)) return;
        const curIdx = curList.findIndex(x => x.id === id);
        const curItem = curIdx >= 0 ? curList[curIdx] : undefined;
        if (eq(curItem, tgtItem)) return;
        if (!eq(curItem, expItem)) {
          const teacherName = tgtItem?.teacher || expItem?.teacher || curItem?.teacher || 'Teacher';
          conflicts.push({
            label: `Long leave · ${teacherName}`,
            current: fmtLL(curItem),
            target: fmtLL(tgtItem)
          });
        }
        if (!tgtItem) {
          if (curIdx >= 0) curList = curList.filter(x => x.id !== id);
        } else if (curIdx >= 0) {
          curList[curIdx] = deepClone(tgtItem);
        } else {
          curList.push(deepClone(tgtItem));
        }
        changed = true;
      });
      out[k] = curList;
      return;
    }

    // 1c. Conflict & subject-repeat exception arrays: item-level set diff
    if (k === 'conflictExceptions' || k === 'subjectConflictExceptions') {
      const expList = (expected as unknown[]) || [];
      const tgtList = (target as unknown[]) || [];
      const curList = ((out[k] as unknown[]) || []).map(x => deepClone(x));

      const toRemove = expList.filter(e => !tgtList.some(t => eq(e, t)));
      const toAdd = tgtList.filter(t => !expList.some(e => eq(e, t)));

      let nextList = curList;
      toRemove.forEach(item => {
        const idx = nextList.findIndex(c => eq(c, item));
        if (idx >= 0) {
          nextList = [...nextList.slice(0, idx), ...nextList.slice(idx + 1)];
          changed = true;
        }
      });
      toAdd.forEach(item => {
        if (!nextList.some(c => eq(c, item))) {
          nextList = [...nextList, deepClone(item)];
          changed = true;
        }
      });
      out[k] = nextList;
      return;
    }

    // 1d. Master string lists (teachers, subjects): targeted add/remove/rename
    if (k === 'teachers' || k === 'subjects') {
      const expList = (expected as string[]) || [];
      const tgtList = (target as string[]) || [];
      let curList = ((out[k] as string[]) || []).slice();
      const label = k === 'teachers' ? 'Teacher' : 'Subject';

      const addedInExp = expList.filter(x => !tgtList.includes(x));
      const removedFromExp = tgtList.filter(x => !expList.includes(x));

      // Case: pure additions to undo (or removals to redo) -> remove addedInExp
      if (addedInExp.length > 0 && removedFromExp.length === 0) {
        addedInExp.forEach(name => {
          if (!curList.includes(name)) return;
          // Warn if this teacher/subject is currently assigned in any class schedule
          const classesList = (out.classes as ClassItem[]) || [];
          const usedIn = classesList
            .filter(c =>
              k === 'teachers'
                ? c[1] === name || c[4]?.includes(name) || (c[5] || []).some(s => s && s.teacher === name)
                : c[3]?.includes(name) || (c[5] || []).some(s => s && s.subject === name)
            )
            .map(c => c[0]);
          if (usedIn.length > 0) {
            conflicts.push({
              label: `${label} · ${name}`,
              current: `Assigned in ${usedIn.slice(0, 3).join(', ')}${usedIn.length > 3 ? '…' : ''}`,
              target: '(remove from list)'
            });
          }
          curList = curList.filter(x => x !== name);
          changed = true;
        });
        out[k] = curList;
        return;
      }

      // Case: pure removals to restore -> re-insert missing items
      if (removedFromExp.length > 0 && addedInExp.length === 0) {
        removedFromExp.forEach(name => {
          if (curList.includes(name)) return;
          const origIdx = tgtList.indexOf(name);
          if (origIdx >= 0 && origIdx <= curList.length) {
            curList.splice(origIdx, 0, name);
          } else {
            curList.push(name);
          }
          changed = true;
        });
        out[k] = curList;
        return;
      }

      // Case: 1-to-1 rename
      if (expList.length === tgtList.length && addedInExp.length === 1 && removedFromExp.length === 1) {
        const fromName = addedInExp[0];
        const toName = removedFromExp[0];
        const idx = curList.indexOf(fromName);
        if (idx >= 0) {
          if (curList.includes(toName)) {
            conflicts.push({
              label: `${label} rename`,
              current: `"${toName}" already exists`,
              target: `${fromName} → ${toName}`
            });
          } else {
            curList[idx] = toName;
            changed = true;
          }
        } else if (!curList.includes(toName)) {
          conflicts.push({
            label: `${label} rename`,
            current: `"${fromName}" was changed or removed later`,
            target: `Restore "${toName}"`
          });
          curList.push(toName);
          changed = true;
        }
        out[k] = curList;
        return;
      }

      // Fallback: reorder or complex change
      if (!eq(curList, tgtList)) {
        if (!eq(curList, expList)) {
          conflicts.push({
            label: `${label}s list`,
            current: `${curList.length} items (modified later)`,
            target: `${tgtList.length} items`
          });
        }
        out[k] = deepClone(tgtList);
        changed = true;
      }
      return;
    }

    // 1e. Structural `classes` array edits (add/remove/rename/reorder)
    if (k === 'classes') {
      const expList = (expected as ClassItem[]) || [];
      const tgtList = (target as ClassItem[]) || [];
      let curList = ((out.classes as ClassItem[]) || []).map(c => deepClone(c));
      const periodsLen = ((out.periods as number[]) || current.periods).length;

      const expNames = expList.map(c => c[0]);
      const tgtNames = tgtList.map(c => c[0]);
      const addedInExp = expNames.filter(n => !tgtNames.includes(n));
      const removedFromExp = tgtNames.filter(n => !expNames.includes(n));

      // Pure class addition(s) -> remove those classes without touching other classes
      if (addedInExp.length > 0 && removedFromExp.length === 0) {
        addedInExp.forEach(name => {
          const curCls = curList.find(c => c[0] === name);
          if (!curCls) return;
          const expCls = expList.find(c => c[0] === name);
          if (expCls && !eq(curCls, expCls)) {
            conflicts.push({
              label: `Class · ${name}`,
              current: 'Has newer schedule edits',
              target: '(remove class)'
            });
          }
          curList = curList.filter(c => c[0] !== name);
          changed = true;
        });
        out.classes = curList;
        return;
      }

      // Pure class removal(s) -> re-add those classes preserving newer classes
      if (removedFromExp.length > 0 && addedInExp.length === 0) {
        removedFromExp.forEach(name => {
          if (curList.some(c => c[0] === name)) return;
          const tgtCls = tgtList.find(c => c[0] === name);
          if (!tgtCls) return;
          const resized = resizeClassItem(tgtCls, periodsLen);
          const origIdx = tgtNames.indexOf(name);
          if (origIdx >= 0 && origIdx <= curList.length) curList.splice(origIdx, 0, resized);
          else curList.push(resized);
          changed = true;
        });
        out.classes = curList;
        return;
      }

      // Pure 1-to-1 class rename -> rename in place while keeping newer schedule edits!
      if (expList.length === tgtList.length && addedInExp.length === 1 && removedFromExp.length === 1) {
        const fromName = addedInExp[0];
        const toName = removedFromExp[0];
        const idx = curList.findIndex(c => c[0] === fromName);
        if (idx >= 0) {
          if (curList.some(c => c[0] === toName)) {
            conflicts.push({
              label: 'Class rename',
              current: `"${toName}" already exists`,
              target: `${fromName} → ${toName}`
            });
          } else {
            const expCls = expList.find(c => c[0] === fromName);
            const tgtCls = tgtList.find(c => c[0] === toName);
            curList[idx] = [
              toName,
              expCls && tgtCls && expCls[1] !== tgtCls[1] ? tgtCls[1] : curList[idx][1],
              expCls && tgtCls && expCls[2] !== tgtCls[2] ? tgtCls[2] : curList[idx][2],
              curList[idx][3],
              curList[idx][4],
              curList[idx][5]
            ];
            changed = true;
          }
        } else if (!curList.some(c => c[0] === toName)) {
          conflicts.push({
            label: 'Class rename',
            current: `"${fromName}" was renamed or removed later`,
            target: `Restore "${toName}"`
          });
        }
        out.classes = curList;
        return;
      }

      // Fallback: reorder or bulk reset
      if (!eq(curList, tgtList)) {
        if (!eq(curList, expList)) {
          conflicts.push({
            label: 'Classes & timetable',
            current: `${curList.length} classes (modified later)`,
            target: `${tgtList.length} classes`
          });
        }
        out.classes = deepClone(tgtList);
        changed = true;
      }
      return;
    }

    // 1f. Scalar / settings fields
    const curVal = out[k];
    if (eq(curVal, tgtValForCompare(target))) return;
    if (!eq(curVal, expected)) {
      conflicts.push({
        label: FIELD_LABELS[k] || k,
        current: short(curVal),
        target: short(target)
      });
    }
    if (target === undefined) delete out[k];
    else out[k] = deepClone(target);
    changed = true;
  });

  // 2. Handle in-place class edits cell-by-cell
  if (patch.cls) {
    const curClasses = ((out.classes as ClassItem[]) || []).map(c => deepClone(c));
    const periods = ((out.periods as number[]) || current.periods);

    Object.keys(patch.cls).forEach(idxStr => {
      const part = patch.cls![idxStr];
      const expCls = part[expectedKey] as ClassItem;
      const tgtCls = part[targetKey] as ClassItem;
      if (!expCls || !tgtCls || eq(expCls, tgtCls)) return;

      // Find matching class by name first (safe across class reorders), fallback to index
      let ci = curClasses.findIndex(c => c[0] === expCls[0]);
      if (ci < 0) ci = curClasses.findIndex(c => c[0] === tgtCls[0]);
      if (ci < 0) {
        const rawIdx = Number(idxStr);
        if (rawIdx >= 0 && rawIdx < curClasses.length && curClasses[rawIdx][0] === expCls[0]) {
          ci = rawIdx;
        }
      }

      if (ci < 0) {
        conflicts.push({
          label: `Class · ${expCls[0]}`,
          current: '(class was removed or renamed)',
          target: 'Restore class'
        });
        curClasses.push(resizeClassItem(tgtCls, periods.length));
        changed = true;
        return;
      }

      const curCls = curClasses[ci];
      const subs = curCls[3].slice();
      const teas = curCls[4].slice();
      const s2s = (curCls[5] || periods.map(() => null)).map(s => (s ? deepClone(s) : null));
      let incharge = curCls[1];
      let section = curCls[2];

      if (expCls[1] !== tgtCls[1] && incharge !== tgtCls[1]) {
        if (incharge !== expCls[1]) {
          conflicts.push({
            label: `${curCls[0]} · Incharge`,
            current: short(incharge),
            target: short(tgtCls[1])
          });
        }
        incharge = tgtCls[1];
        changed = true;
      }

      if (expCls[2] !== tgtCls[2] && section !== tgtCls[2]) {
        if (section !== expCls[2]) {
          conflicts.push({
            label: `${curCls[0]} · Section`,
            current: short(section),
            target: short(tgtCls[2])
          });
        }
        section = tgtCls[2];
        changed = true;
      }

      const maxP = Math.max(expCls[3]?.length || 0, tgtCls[3]?.length || 0);
      for (let p = 0; p < maxP; p++) {
        const expCell = [expCls[3]?.[p] || '', expCls[4]?.[p] || '', expCls[5]?.[p] || null];
        const tgtCell = [tgtCls[3]?.[p] || '', tgtCls[4]?.[p] || '', tgtCls[5]?.[p] || null];
        if (eq(expCell, tgtCell)) continue;

        if (p >= periods.length) {
          conflicts.push({
            label: `${curCls[0]} · Period ${p + 1}`,
            current: '(period removed)',
            target: cellText(tgtCls, p)
          });
          continue;
        }

        const curCell = [subs[p] || '', teas[p] || '', s2s[p] || null];
        if (eq(curCell, tgtCell)) continue;

        if (!eq(curCell, expCell)) {
          conflicts.push({
            label: `${curCls[0]} · Period ${periods[p] ?? p + 1}`,
            current: cellText(curCls, p),
            target: cellText(tgtCls, p)
          });
        }

        subs[p] = tgtCls[3]?.[p] || '';
        teas[p] = tgtCls[4]?.[p] || '';
        s2s[p] = tgtCls[5]?.[p] ? deepClone(tgtCls[5][p]) : null;
        changed = true;
      }

      curClasses[ci] = [curCls[0], incharge, section, subs, teas, s2s];
    });

    out.classes = curClasses;
  }

  if (!changed) {
    return { status: 'noop', conflicts: [], nextData: current };
  }
  return {
    status: conflicts.length > 0 ? 'conflict' : 'clean',
    conflicts,
    nextData: out as unknown as TimetableData
  };
}

function tgtValForCompare(v: unknown): unknown {
  return v;
}

// ---------------------------------------------------------------- description

const FIELD_LABELS: Record<string, string> = {
  schoolName: 'School name',
  academicYear: 'Academic year',
  printAcademicYear: 'Print academic year',
  printNote: 'Print note',
  wholeTitle: 'Whole school title',
  allTeachersTitle: 'All teachers title',
  periods: 'Periods',
  breakAfter: 'Break after period',
  daysPerWeek: 'Days per week',
  days: 'Days',
  periodTimes: 'Period timings',
  fridayTimings: 'Friday timings',
  schoolTimingsTitle: 'Timings title',
  effectiveFromDate: 'Effective from',
  assemblyTime: 'Assembly time',
  showTimingsSignature: 'Timings signature',
  autoChainTimes: 'Auto-chain times',
  freeStaffIncludeNonTeaching: 'Free staff: include non-teaching',
  substituteIncludeNonTeaching: 'Substitute: include non-teaching',
  substituteRecommendWorkload: 'Substitute: recommend by workload',
  substituteRecommendGroup: 'Substitute: recommend by group',
  hideEmptyTeachersInTT: 'Hide empty teachers',
  periodsDisplay: 'Periods display',
  printSize: 'Print size',
  printOrientation: 'Print orientation',
  printFontPt: 'Print font size',
  printTimes: 'Print times',
  printBreakCol: 'Print break column',
  stripSize: 'Strip size',
  viewSize: 'View size',
  schoolLogo: 'School logo',
  signatureEnabled: 'Signature',
  leaveDate: 'Leave date'
};

const MASTER_KEYS = new Set(['teachers', 'subjects', 'teacherInfo']);
const LEAVE_KEYS = new Set(['teacherLeaves', 'longLeaves', 'substituteBoards', 'leaveDate']);

function short(v: unknown): string {
  if (v === undefined || v === null || v === '') return '(empty)';
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  if (typeof v === 'string') return v.length > 40 ? v.slice(0, 37) + '…' : v;
  if (typeof v === 'number') return String(v);
  return 'changed';
}

function cellText(c: ClassItem, p: number): string {
  const sub = c[3]?.[p] || '';
  const tea = c[4]?.[p] || '';
  const s2 = c[5]?.[p] || null;
  if (!sub && !tea && !s2) return '(empty)';
  let t = `${sub || '—'} / ${tea || '—'}`;
  if (s2) {
    if (s2.mode === 'same') {
      const d = (s2.days || []).map(i => (DAY_NAMES[i] || '').slice(0, 3)).join(', ');
      t += ` + ${s2.subject || '—'} (same teacher${d ? ` · ${d}` : ''})`;
    } else if (s2.mode === 'parallel') {
      t += ` + ${s2.subject || '—'} / ${s2.teacher || '—'} (parallel)`;
    } else {
      const d = (s2.days || []).map(i => (DAY_NAMES[i] || '').slice(0, 3)).join(', ');
      t += ` + ${s2.subject || '—'} / ${s2.teacher || '—'} (rotation ${d})`;
    }
  }
  return t;
}

function listRows(label: string, before: string[], after: string[]): ChangeRow[] {
  const rows: ChangeRow[] = [];
  if (before.length === after.length) {
    before.forEach((b, i) => {
      if (b !== after[i]) rows.push({ label: `${label} renamed`, before: b, after: after[i] });
    });
    if (!rows.length) rows.push({ label: `${label} list order`, before: 'old order', after: 'new order' });
    return rows;
  }
  after.filter(x => !before.includes(x)).forEach(x => rows.push({ label: `${label} added`, before: '(none)', after: x }));
  before.filter(x => !after.includes(x)).forEach(x => rows.push({ label: `${label} removed`, before: x, after: '(removed)' }));
  if (!rows.length) rows.push({ label: `${label} list`, before: `${before.length}`, after: `${after.length}` });
  return rows;
}

function classRows(pc: ClassItem, nc: ClassItem, periods: number[]): ChangeRow[] {
  const rows: ChangeRow[] = [];
  const name = nc[0];
  if (pc[0] !== nc[0]) rows.push({ label: 'Class name', before: pc[0], after: nc[0] });
  if (pc[1] !== nc[1]) rows.push({ label: `${name} · Incharge`, before: short(pc[1]), after: short(nc[1]) });
  if (pc[2] !== nc[2]) rows.push({ label: `${name} · Section`, before: short(pc[2]), after: short(nc[2]) });
  const count = Math.max(pc[3]?.length || 0, nc[3]?.length || 0);
  for (let p = 0; p < count; p++) {
    const b = cellText(pc, p);
    const a = cellText(nc, p);
    if (b !== a) rows.push({ label: `${name} · Period ${periods[p] ?? p + 1}`, before: b, after: a });
  }
  return rows;
}

/** Builds the readable "what changed" description for one patch. */
export function describeChange(
  _prev: TimetableData,
  next: TimetableData,
  patch: Patch,
  meta?: { tag?: string; where?: string }
): { tag: string; where: string; rows: ChangeRow[]; more: number } {
  const rows: ChangeRow[] = [];
  const groups = new Set<string>();
  const keys = Object.keys(patch.keys);
  const renameCascade = keys.includes('teachers') || keys.includes('subjects');

  // single-class edits
  let cellsOnly = true;
  if (patch.cls && !renameCascade) {
    groups.add('EDITOR');
    Object.keys(patch.cls).forEach(idx => {
      const part = patch.cls![idx];
      const r = classRows(part.b as ClassItem, part.a as ClassItem, next.periods);
      r.forEach(x => {
        if (!x.label.includes('Period')) cellsOnly = false;
      });
      rows.push(...r);
    });
  } else if (patch.cls) {
    groups.add('MASTER LISTS');
  }

  keys.forEach(k => {
    const part = patch.keys[k];
    if (k === 'classes') {
      const b = (part.b as ClassItem[]) || [];
      const a = (part.a as ClassItem[]) || [];
      groups.add('MASTER LISTS');
      if (b.length === a.length) {
        b.forEach((c, i) => {
          if (c[0] !== a[i][0]) rows.push({ label: 'Class renamed', before: c[0], after: a[i][0] });
        });
        if (!rows.some(r => r.label === 'Class renamed')) rows.push({ label: 'Classes order', before: 'old order', after: 'new order' });
      } else {
        const bn = b.map(c => c[0]);
        const an = a.map(c => c[0]);
        an.filter(x => !bn.includes(x)).forEach(x => rows.push({ label: 'Class added', before: '(none)', after: x }));
        bn.filter(x => !an.includes(x)).forEach(x => rows.push({ label: 'Class removed', before: x, after: '(removed)' }));
      }
      return;
    }
    if (k === 'teachers') {
      groups.add('MASTER LISTS');
      rows.push(...listRows('Teacher', (part.b as string[]) || [], (part.a as string[]) || []));
      return;
    }
    if (k === 'subjects') {
      groups.add('MASTER LISTS');
      rows.push(...listRows('Subject', (part.b as string[]) || [], (part.a as string[]) || []));
      return;
    }
    if (k === 'teacherInfo') {
      groups.add('MASTER LISTS');
      const b = (part.b || {}) as Record<string, { qual?: string; rank?: string; desig?: string }>;
      const a = (part.a || {}) as Record<string, { qual?: string; rank?: string; desig?: string }>;
      const fmt = (i?: { qual?: string; rank?: string; desig?: string }) =>
        i ? [i.qual, i.rank, i.desig].filter(Boolean).join(' · ') || '(empty)' : '(none)';
      new Set([...Object.keys(b), ...Object.keys(a)]).forEach(t => {
        if (!eq(b[t], a[t])) {
          // a pure rename shows up in the Teachers list already
          if (renameCascade && (!b[t] || !a[t])) return;
          rows.push({ label: `Teacher details · ${t}`, before: fmt(b[t]), after: fmt(a[t]) });
        }
      });
      return;
    }
    if (k === 'teacherLeaves') {
      groups.add('LEAVES');
      const b = (part.b || {}) as Record<string, string[]>;
      const a = (part.a || {}) as Record<string, string[]>;
      new Set([...Object.keys(b), ...Object.keys(a)]).forEach(d => {
        if (!eq(b[d], a[d])) {
          rows.push({ label: `Leave · ${d}`, before: (b[d] || []).join(', ') || '(none)', after: (a[d] || []).join(', ') || '(none)' });
        }
      });
      return;
    }
    if (k === 'longLeaves') {
      groups.add('LEAVES');
      type LL = { id: string; teacher: string; from: string; to: string };
      const b = ((part.b as LL[]) || []);
      const a = ((part.a as LL[]) || []);
      const f = (l?: LL) => (l ? `${l.from} → ${l.to || 'open'}` : '(none)');
      a.forEach(l => {
        const old = b.find(x => x.id === l.id);
        if (!old || !eq(old, l)) rows.push({ label: `Long leave · ${l.teacher}`, before: f(old), after: f(l) });
      });
      b.forEach(l => {
        if (!a.find(x => x.id === l.id)) rows.push({ label: `Long leave · ${l.teacher}`, before: f(l), after: '(removed)' });
      });
      return;
    }
    if (k === 'substituteBoards') {
      groups.add('SUBSTITUTE');
      type SB = { absent: string[]; assigned: Record<string, Record<string, string>> };
      const b = (part.b || {}) as Record<string, SB>;
      const a = (part.a || {}) as Record<string, SB>;
      const f = (s?: SB) => {
        if (!s) return '(none)';
        const covered = Object.values(s.assigned || {}).reduce((n, o) => n + Object.keys(o).length, 0);
        return `${s.absent.length} absent, ${covered} covered`;
      };
      new Set([...Object.keys(b), ...Object.keys(a)]).forEach(d => {
        if (!eq(b[d], a[d])) rows.push({ label: `Substitute board · ${d}`, before: f(b[d]), after: f(a[d]) });
      });
      return;
    }
    if (k === 'conflictExceptions') {
      groups.add('CONFLICTS');
      const b = (part.b as unknown[]) || [];
      const a = (part.a as unknown[]) || [];
      rows.push({ label: 'Marked as intentional', before: `${b.length}`, after: `${a.length}` });
      return;
    }
    if (k === 'subjectConflictExceptions') {
      groups.add('CONFLICTS');
      const b = (part.b as unknown[]) || [];
      const a = (part.a as unknown[]) || [];
      rows.push({ label: 'Allowed subject repeats', before: `${b.length}`, after: `${a.length}` });
      return;
    }
    groups.add(LEAVE_KEYS.has(k) ? 'LEAVES' : MASTER_KEYS.has(k) ? 'MASTER LISTS' : 'SETTINGS');
    if (k === 'schoolLogo') {
      rows.push({ label: 'School logo', before: part.b ? 'logo' : '(none)', after: part.a ? 'logo' : '(none)' });
      return;
    }
    rows.push({ label: FIELD_LABELS[k] || k, before: short(part.b), after: short(part.a) });
  });

  let tag = 'CHANGE';
  if (groups.size === 1) tag = Array.from(groups)[0];
  else if (groups.has('MASTER LISTS')) tag = 'MASTER LISTS';
  else if (groups.size > 1) tag = 'MULTIPLE';
  if (tag === 'EDITOR' && cellsOnly && rows.length && rows.every(r => r.after === '(empty)')) tag = 'EDITOR · CLEAR';

  const total = rows.length;
  const shown = rows.slice(0, MAX_ROWS);
  const where = total === 1 ? shown[0].label : `${total} changes`;

  return {
    tag: meta?.tag || tag,
    where: meta?.where || where,
    rows: shown,
    more: Math.max(0, total - shown.length)
  };
}

export function newEntryId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// ---------------------------------------------------------------- expiry

/** Drops changes older than HISTORY_DAYS. */
export function pruneHistory(h: HistoryState, now: number = Date.now()): HistoryState {
  const limit = now - HISTORY_DAYS * 24 * 60 * 60 * 1000;
  const undo = h.undo.filter(e => e.ts >= limit);
  // redo entries must stay a complete chain: if any expired, forget them all
  const redo = h.redo.every(e => e.ts >= limit) ? h.redo : [];
  if (undo.length === h.undo.length && redo.length === h.redo.length) return h;
  return { undo, redo };
}

// ---------------------------------------------------------------- storage

/** Loads the saved history, but only if it belongs to exactly the data currently saved. */
export function loadHistory(savedDataStr: string): HistoryState {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw || !savedDataStr) return EMPTY_HISTORY;
    const p = JSON.parse(raw);
    if (!p || p.head !== hashString(savedDataStr) || !Array.isArray(p.undo) || !Array.isArray(p.redo)) {
      return EMPTY_HISTORY;
    }
    return pruneHistory({ undo: p.undo, redo: p.redo });
  } catch {
    return EMPTY_HISTORY;
  }
}

/**
 * Saves the history. If the browser storage is full, the oldest entries are dropped
 * until it fits. Returns what was really kept.
 */
export function saveHistory(h: HistoryState, dataStr: string): HistoryState {
  let cur = h;
  const head = hashString(dataStr);
  for (let i = 0; i < 200; i++) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify({ head, undo: cur.undo, redo: cur.redo }));
      return cur;
    } catch {
      if (cur.undo.length > 1) cur = { ...cur, undo: cur.undo.slice(1) };
      else if (cur.redo.length) cur = { ...cur, redo: cur.redo.slice(1) };
      else if (cur.undo.length) cur = { ...cur, undo: [] };
      else break;
    }
  }
  try { localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
  return EMPTY_HISTORY;
}

export function clearSavedHistory() {
  try { localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
}
