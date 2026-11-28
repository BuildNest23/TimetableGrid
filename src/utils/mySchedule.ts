import { DAY_NAMES, TimetableData } from '../types/timetable';
import {
  DaySlot,
  getDaySchedule,
  getLiveScheduleStatus,
  getSchoolDayIndex,
  parseTimeToMinutes
} from './liveSchedule';
import { getPeriodTimes } from './timings';

export type AlertLeadMinutes = 0 | 2 | 5 | 10;

export interface MyTeacherPrefs {
  teacherName: string;
  notificationsEnabled: boolean;
  leadMinutes: AlertLeadMinutes;
  notifyFreePeriods: boolean;
}

export interface MyAssignment {
  className: string;
  subject: string;
  kind: 'regular' | 'parallel' | 'rotation' | 'substitute';
  coveringFor?: string;
}

export interface TeacherTimelineItem {
  kind: 'assembly' | 'break' | 'period';
  label: string;
  periodNum?: number;
  periodIndex?: number;
  startStr: string;
  endStr: string;
  startMins: number | null;
  endMins: number | null;
  assignments: MyAssignment[];
  isFree: boolean;
}

export interface TeacherDaySummary {
  dayIndex: number;
  dayName: string;
  isSchoolDay: boolean;
  isFridayTimings: boolean;
  items: TeacherTimelineItem[];
  periodItems: TeacherTimelineItem[];
  teachingCount: number;
  freeCount: number;
  substituteCount: number;
  hasTimings: boolean;
}

export type TeacherLiveKind =
  | 'teaching_now'
  | 'free_now'
  | 'break_now'
  | 'assembly_now'
  | 'passing'
  | 'before_school'
  | 'after_school'
  | 'weekend'
  | 'no_timings';

export interface TeacherLiveFocus {
  kind: TeacherLiveKind;
  headline: string;
  detail: string;
  currentItem?: TeacherTimelineItem;
  nextTeachingItem?: TeacherTimelineItem;
  nextSlotLabel?: string;
  progressPercent: number;
  remainingMinutes: number;
  untilNextTeachingMinutes: number | null;
  todaySummary: TeacherDaySummary;
  nowMinutes: number;
}

export interface ScheduledPeriodAlert {
  id: number;
  /** Android java.util.Calendar DAY_OF_WEEK (1=Sunday, 2=Monday ... 7=Saturday) */
  calendarDayOfWeek: number;
  dayIndex: number;
  periodNum: number;
  hour: number;
  minute: number;
  title: string;
  body: string;
  bigText: string;
  subText: string;
  isFree: boolean;
}

// Maps 0-based school dayIndex (0=Mon .. 5=Sat, 6=Sun) -> java.util.Calendar.DAY_OF_WEEK
const DAY_INDEX_TO_CALENDAR_DOW = [2, 3, 4, 5, 6, 7, 1];

export function getTeacherInchargeClasses(data: TimetableData, teacherName: string): string[] {
  if (!teacherName) return [];
  return data.classes
    .filter(c => c[1] === teacherName)
    .map(c => c[0] || 'Untitled Class');
}

function getRegularTeacherAssignmentsForPeriod(
  data: TimetableData,
  teacherName: string,
  dayIndex: number,
  periodIndex: number
): MyAssignment[] {
  if (!teacherName) return [];
  const results: MyAssignment[] = [];

  for (const c of data.classes) {
    const className = c[0] || 'Untitled Class';
    const baseSubject = c[3]?.[periodIndex] || '';
    const baseTeacher = c[4]?.[periodIndex] || '';
    const slot2 = c[5]?.[periodIndex];

    if (slot2 && (slot2.subject || slot2.teacher)) {
      if (slot2.mode === 'rotation') {
        const appliesToday = Array.isArray(slot2.days) && slot2.days.includes(dayIndex);
        if (appliesToday) {
          const effTeacher = slot2.teacher || baseTeacher;
          const effSubject = slot2.subject || baseSubject;
          if (effTeacher === teacherName) {
            results.push({
              className,
              subject: effSubject || 'Class',
              kind: 'rotation'
            });
          }
          continue;
        }
      } else if (slot2.mode === 'same') {
        const effTeacher = baseTeacher || slot2.teacher;
        let effSubject = baseSubject;
        const appliesToday = Array.isArray(slot2.days) && slot2.days.includes(dayIndex);
        if (slot2.days?.length) {
          if (appliesToday && slot2.subject) {
            effSubject = slot2.subject;
          }
        } else if (slot2.subject && slot2.subject !== baseSubject) {
          effSubject = baseSubject ? `${baseSubject} / ${slot2.subject}` : slot2.subject;
        }
        if (effTeacher === teacherName) {
          results.push({
            className,
            subject: effSubject || 'Class',
            kind: 'regular'
          });
        }
        continue;
      } else if (slot2.mode === 'parallel') {
        if (baseTeacher === teacherName) {
          results.push({
            className,
            subject: baseSubject || 'Class',
            kind: 'regular'
          });
        }
        if (slot2.teacher === teacherName) {
          results.push({
            className,
            subject: slot2.subject || baseSubject || 'Class',
            kind: 'parallel'
          });
        }
        continue;
      }
    }

    if (baseTeacher === teacherName) {
      results.push({
        className,
        subject: baseSubject || 'Class',
        kind: 'regular'
      });
    }
  }

  return results;
}

/**
 * Resolves all classes a teacher is responsible for during a specific day + period,
 * including regular slots, rotation/parallel Slot2 entries, and optional date-specific
 * substitute coverage from the Substitute Board.
 */
export function getTeacherAssignmentsForPeriod(
  data: TimetableData,
  teacherName: string,
  dayIndex: number,
  periodIndex: number,
  dateStr?: string
): MyAssignment[] {
  if (!teacherName) return [];
  const results = getRegularTeacherAssignmentsForPeriod(data, teacherName, dayIndex, periodIndex);

  if (dateStr) {
    const board = data.substituteBoards?.[dateStr];
    if (board && board.assigned) {
      for (const [absentTeacher, periodMap] of Object.entries(board.assigned)) {
        if (!periodMap || periodMap[String(periodIndex)] !== teacherName) continue;
        const covered = getRegularTeacherAssignmentsForPeriod(data, absentTeacher, dayIndex, periodIndex);
        if (covered.length > 0) {
          for (const item of covered) {
            results.push({
              className: item.className,
              subject: item.subject,
              kind: 'substitute',
              coveringFor: absentTeacher
            });
          }
        } else {
          results.push({
            className: 'Substitute Cover',
            subject: `Covering ${absentTeacher}`,
            kind: 'substitute',
            coveringFor: absentTeacher
          });
        }
      }
    }
  }

  return results;
}

/**
 * Builds the teacher's full chronological timeline for a single school day.
 * Works both when timings are configured and when timings have not yet been entered.
 */
export function getTeacherDaySummary(
  data: TimetableData,
  teacherName: string,
  dayIndex: number,
  dateStr?: string
): TeacherDaySummary {
  const isSchoolDay = dayIndex >= 0 && dayIndex < data.daysPerWeek;
  const dayName = DAY_NAMES[dayIndex] || `Day ${dayIndex + 1}`;
  const ft = data.fridayTimings;
  const hasFriTimes = !!(ft && Array.isArray(ft.periodTimes) && ft.periodTimes.some(pt => pt && (pt.start || pt.end)));
  const targetFriDayIndex = typeof ft?.dayIndex === 'number' ? ft.dayIndex : 4;
  const isFridayTimings = hasFriTimes && targetFriDayIndex === dayIndex;

  const timingsData = getPeriodTimes(data);
  const breakInfo = isFridayTimings ? timingsData.fridayBreak : timingsData.normalBreak;
  const breakAfter = breakInfo.breakAfter;
  const rawTimes = isFridayTimings ? ft.periodTimes : data.periodTimes;
  const assemblyTime = isFridayTimings ? ft.assemblyTime : data.assemblyTime;

  const items: TeacherTimelineItem[] = [];
  const periodItems: TeacherTimelineItem[] = [];
  let hasTimings = false;

  if (assemblyTime && (assemblyTime.start || assemblyTime.end)) {
    const sMins = parseTimeToMinutes(assemblyTime.start);
    const eMins = parseTimeToMinutes(assemblyTime.end);
    if (sMins !== null && eMins !== null && eMins > sMins) {
      hasTimings = true;
    }
    items.push({
      kind: 'assembly',
      label: 'Assembly',
      startStr: assemblyTime.start || '',
      endStr: assemblyTime.end || '',
      startMins: sMins,
      endMins: eMins,
      assignments: [],
      isFree: true
    });
  }

  let teachingCount = 0;
  let freeCount = 0;
  let substituteCount = 0;

  data.periods.forEach((pNum, pi) => {
    const pt =
      isFridayTimings && rawTimes?.[pi]?.start
        ? rawTimes[pi]
        : data.periodTimes?.[pi] || { start: '', end: '' };
    const startMins = parseTimeToMinutes(pt.start);
    const endMins = parseTimeToMinutes(pt.end);
    if (startMins !== null && endMins !== null && endMins > startMins) {
      hasTimings = true;
    }

    const assignments = getTeacherAssignmentsForPeriod(data, teacherName, dayIndex, pi, dateStr);
    const isFree = assignments.length === 0;
    if (isFree) {
      freeCount++;
    } else {
      teachingCount++;
      if (assignments.some(a => a.kind === 'substitute')) {
        substituteCount++;
      }
    }

    const periodItem: TeacherTimelineItem = {
      kind: 'period',
      label: `Period ${pNum}`,
      periodNum: pNum,
      periodIndex: pi,
      startStr: pt.start || '',
      endStr: pt.end || '',
      startMins,
      endMins,
      assignments,
      isFree
    };
    items.push(periodItem);
    periodItems.push(periodItem);

    if (breakAfter === pNum && pi < data.periods.length - 1) {
      const nextPt =
        isFridayTimings && rawTimes?.[pi + 1]?.start
          ? rawTimes[pi + 1]
          : data.periodTimes?.[pi + 1];
      const bStart = pt.end || '';
      const bEnd = nextPt?.start || '';
      items.push({
        kind: 'break',
        label: breakInfo.label || 'Break',
        startStr: bStart,
        endStr: bEnd,
        startMins: parseTimeToMinutes(bStart),
        endMins: parseTimeToMinutes(bEnd),
        assignments: [],
        isFree: true
      });
    }
  });

  return {
    dayIndex,
    dayName,
    isSchoolDay,
    isFridayTimings,
    items,
    periodItems,
    teachingCount,
    freeCount,
    substituteCount,
    hasTimings
  };
}

export function formatMinutesDuration(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  if (safe < 60) return `${safe} min`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatAssignmentSummary(assignments: MyAssignment[]): {
  classesText: string;
  subjectsText: string;
} {
  if (assignments.length === 0) {
    return { classesText: 'Free Period', subjectsText: 'No class assigned' };
  }
  const classes = Array.from(new Set(assignments.map(a => a.className)));
  const subjects = Array.from(new Set(assignments.map(a => a.subject)));
  return {
    classesText: classes.join(' & '),
    subjectsText: subjects.join(' · ')
  };
}

/**
 * Computes the live "right now / up next" focus card state for a specific teacher.
 */
export function getTeacherLiveFocus(
  data: TimetableData,
  teacherName: string,
  now: Date,
  todayKey: string
): TeacherLiveFocus {
  const dayIndex = getSchoolDayIndex(now);
  const todaySummary = getTeacherDaySummary(data, teacherName, dayIndex, todayKey);
  const live = getLiveScheduleStatus(data, now);
  const nowMinutes = live.nowMinutes;

  const findNextTeaching = (afterMins: number, excludePeriodIndex?: number): TeacherTimelineItem | undefined => {
    return todaySummary.periodItems.find(item => {
      if (item.isFree) return false;
      if (excludePeriodIndex !== undefined && item.periodIndex === excludePeriodIndex) return false;
      if (item.startMins === null) return false;
      return item.startMins >= afterMins;
    });
  };

  if (live.type === 'weekend') {
    return {
      kind: 'weekend',
      headline: 'No School Today',
      detail: `${todaySummary.dayName} is outside your ${data.daysPerWeek}-day school week`,
      progressPercent: 0,
      remainingMinutes: 0,
      untilNextTeachingMinutes: null,
      todaySummary,
      nowMinutes
    };
  }

  if (live.type === 'no_timings') {
    return {
      kind: 'no_timings',
      headline: 'Period Timings Not Set',
      detail: 'Add period start & end times in School Setup for live tracking and notifications',
      progressPercent: 0,
      remainingMinutes: 0,
      untilNextTeachingMinutes: null,
      todaySummary,
      nowMinutes
    };
  }

  if (live.type === 'before_school') {
    const nextTeaching = findNextTeaching(nowMinutes);
    const untilNext = nextTeaching && nextTeaching.startMins !== null ? nextTeaching.startMins - nowMinutes : null;
    return {
      kind: 'before_school',
      headline: nextTeaching ? 'Before School Starts' : 'No Teaching Periods Today',
      detail: nextTeaching
        ? `First class is ${nextTeaching.label} at ${nextTeaching.startStr}`
        : `School opens at ${live.nextSlot?.startStr || '—'} · You have no periods scheduled today`,
      nextTeachingItem: nextTeaching,
      nextSlotLabel: live.nextSlot?.label,
      progressPercent: 0,
      remainingMinutes: live.remainingMinutes,
      untilNextTeachingMinutes: untilNext,
      todaySummary,
      nowMinutes
    };
  }

  if (live.type === 'after_school') {
    return {
      kind: 'after_school',
      headline: 'School Day Complete',
      detail: `${todaySummary.teachingCount} teaching ${todaySummary.teachingCount === 1 ? 'period' : 'periods'} completed for ${todaySummary.dayName}`,
      progressPercent: 100,
      remainingMinutes: 0,
      untilNextTeachingMinutes: null,
      todaySummary,
      nowMinutes
    };
  }

  if (live.type === 'assembly' || live.type === 'break') {
    const nextTeaching = findNextTeaching(nowMinutes);
    const untilNext = nextTeaching && nextTeaching.startMins !== null ? nextTeaching.startMins - nowMinutes : null;
    const matchedItem = todaySummary.items.find(it => it.kind === live.type);
    return {
      kind: live.type === 'assembly' ? 'assembly_now' : 'break_now',
      headline: live.title,
      detail: `${live.currentSlot?.startStr || ''} – ${live.currentSlot?.endStr || ''} · ${live.remainingMinutes} min left`,
      currentItem: matchedItem,
      nextTeachingItem: nextTeaching,
      progressPercent: live.progressPercent,
      remainingMinutes: live.remainingMinutes,
      untilNextTeachingMinutes: untilNext,
      todaySummary,
      nowMinutes
    };
  }

  if (live.type === 'passing') {
    const nextTeaching = findNextTeaching(nowMinutes);
    const untilNext = nextTeaching && nextTeaching.startMins !== null ? nextTeaching.startMins - nowMinutes : null;
    return {
      kind: 'passing',
      headline: 'Between Periods',
      detail: live.subtitle,
      nextTeachingItem: nextTeaching,
      nextSlotLabel: live.nextSlot?.label,
      progressPercent: 100,
      remainingMinutes: live.remainingMinutes,
      untilNextTeachingMinutes: untilNext,
      todaySummary,
      nowMinutes
    };
  }

  // live.type === 'period'
  const currentPeriodIdx = live.currentSlot?.periodIndex ?? live.activePeriodIndex;
  const currentItem = todaySummary.periodItems.find(it => it.periodIndex === currentPeriodIdx);
  const nextTeaching = findNextTeaching(
    currentItem?.endMins ?? nowMinutes,
    currentPeriodIdx
  );
  const untilNext =
    nextTeaching && nextTeaching.startMins !== null ? Math.max(0, nextTeaching.startMins - nowMinutes) : null;

  if (currentItem && !currentItem.isFree) {
    const { classesText, subjectsText } = formatAssignmentSummary(currentItem.assignments);
    return {
      kind: 'teaching_now',
      headline: classesText,
      detail: `${subjectsText} · ${currentItem.startStr} – ${currentItem.endStr}`,
      currentItem,
      nextTeachingItem: nextTeaching,
      progressPercent: live.progressPercent,
      remainingMinutes: live.remainingMinutes,
      untilNextTeachingMinutes: untilNext,
      todaySummary,
      nowMinutes
    };
  }

  return {
    kind: 'free_now',
    headline: 'Free Period Right Now',
    detail: currentItem
      ? `${currentItem.label} · ${currentItem.startStr} – ${currentItem.endStr} · ${live.remainingMinutes} min left`
      : live.subtitle,
    currentItem,
    nextTeachingItem: nextTeaching,
    progressPercent: live.progressPercent,
    remainingMinutes: live.remainingMinutes,
    untilNextTeachingMinutes: untilNext,
    todaySummary,
    nowMinutes
  };
}

export interface TeacherWeeklyClassRow {
  className: string;
  subjects: string[];
  periodsPerWeek: number;
}

export function getTeacherWeeklyStats(
  data: TimetableData,
  teacherName: string
): {
  weeklyPeriods: number;
  uniqueClasses: string[];
  uniqueSubjects: string[];
  classBreakdown: TeacherWeeklyClassRow[];
} {
  if (!teacherName) {
    return { weeklyPeriods: 0, uniqueClasses: [], uniqueSubjects: [], classBreakdown: [] };
  }

  let weeklyPeriods = 0;
  const classMap = new Map<string, { subjects: Set<string>; count: number }>();
  const subjectSet = new Set<string>();
  const activeDays = Math.min(Math.max(1, data.daysPerWeek || 5), 7);

  for (let d = 0; d < activeDays; d++) {
    for (let pi = 0; pi < data.periods.length; pi++) {
      const assignments = getRegularTeacherAssignmentsForPeriod(data, teacherName, d, pi);
      if (assignments.length === 0) continue;
      weeklyPeriods++;
      for (const a of assignments) {
        if (a.subject) subjectSet.add(a.subject);
        const entry = classMap.get(a.className) || { subjects: new Set<string>(), count: 0 };
        if (a.subject) entry.subjects.add(a.subject);
        entry.count += 1;
        classMap.set(a.className, entry);
      }
    }
  }

  const classBreakdown: TeacherWeeklyClassRow[] = Array.from(classMap.entries())
    .map(([className, info]) => ({
      className,
      subjects: Array.from(info.subjects),
      periodsPerWeek: info.count
    }))
    .sort((a, b) => b.periodsPerWeek - a.periodsPerWeek || a.className.localeCompare(b.className));

  return {
    weeklyPeriods,
    uniqueClasses: classBreakdown.map(r => r.className),
    uniqueSubjects: Array.from(subjectSet),
    classBreakdown
  };
}

export function hasAnyConfiguredPeriodTimings(data: TimetableData): boolean {
  const normal = Array.isArray(data.periodTimes) && data.periodTimes.some(pt => parseTimeToMinutes(pt?.start) !== null);
  if (normal) return true;
  const fri =
    Array.isArray(data.fridayTimings?.periodTimes) &&
    data.fridayTimings.periodTimes.some(pt => parseTimeToMinutes(pt?.start) !== null);
  return fri;
}

/**
 * Generates the complete list of weekly Android notification alarm specs for the selected teacher.
 * Respects school daysPerWeek, Friday timings overrides, Slot2 rotations/parallels, lead time, and free-period filter.
 */
export function buildWeeklyAlertSpecs(
  data: TimetableData,
  prefs: MyTeacherPrefs
): ScheduledPeriodAlert[] {
  if (!prefs.teacherName) return [];

  const alerts: ScheduledPeriodAlert[] = [];
  const activeDays = Math.min(Math.max(1, data.daysPerWeek || 5), 7);
  const lead = prefs.leadMinutes || 0;
  const schoolSuffix = data.schoolName?.trim() ? `\n${data.schoolName.trim()}` : '';

  for (let dayIndex = 0; dayIndex < activeDays; dayIndex++) {
    const daySchedule = getDaySchedule(data, dayIndex);
    if (!daySchedule.isSchoolDay || daySchedule.periodSlots.length === 0) continue;

    // Precompute all assignments per period for this day so free periods can mention next class
    const dayAssignments = new Map<number, MyAssignment[]>();
    for (const slot of daySchedule.periodSlots) {
      if (slot.periodIndex === undefined) continue;
      dayAssignments.set(
        slot.periodIndex,
        getRegularTeacherAssignmentsForPeriod(data, prefs.teacherName, dayIndex, slot.periodIndex)
      );
    }

    const findNextTeachingSlot = (afterPeriodIdx: number): { slot: DaySlot; assignments: MyAssignment[] } | null => {
      for (const s of daySchedule.periodSlots) {
        if (s.periodIndex === undefined || s.periodIndex <= afterPeriodIdx) continue;
        const asg = dayAssignments.get(s.periodIndex) || [];
        if (asg.length > 0) return { slot: s, assignments: asg };
      }
      return null;
    };

    for (const slot of daySchedule.periodSlots) {
      if (slot.periodIndex === undefined || slot.periodNum === undefined) continue;
      const assignments = dayAssignments.get(slot.periodIndex) || [];
      const isFree = assignments.length === 0;

      if (isFree && !prefs.notifyFreePeriods) continue;

      // Compute trigger minute accounting for lead time
      let triggerTotalMins = slot.startMins - lead;
      let effectiveDayIndex = dayIndex;
      if (triggerTotalMins < 0) {
        triggerTotalMins += 24 * 60;
        effectiveDayIndex = (dayIndex + 6) % 7;
      }
      const hour = Math.floor(triggerTotalMins / 60) % 24;
      const minute = triggerTotalMins % 60;
      const calendarDayOfWeek = DAY_INDEX_TO_CALENDAR_DOW[effectiveDayIndex] ?? 2;

      const timeRange = `${slot.startStr} – ${slot.endStr}`;
      const subText = `${daySchedule.dayName} · ${timeRange}`;

      let title: string;
      let body: string;
      let bigText: string;

      if (isFree) {
        title =
          lead === 0
            ? `Period ${slot.periodNum} · Free Period`
            : `Period ${slot.periodNum} in ${lead} min · Free`;
        const nextClass = findNextTeachingSlot(slot.periodIndex);
        if (nextClass) {
          const nextSummary = formatAssignmentSummary(nextClass.assignments);
          body = `No class assigned · Next: ${nextSummary.classesText} at ${nextClass.slot.startStr}`;
          bigText = `You are free during Period ${slot.periodNum} (${timeRange}).\nNext class: Period ${nextClass.slot.periodNum} · ${nextSummary.classesText} (${nextSummary.subjectsText}) at ${nextClass.slot.startStr}.${schoolSuffix}`;
        } else {
          body = `No class assigned (${timeRange})`;
          bigText = `You are free during Period ${slot.periodNum} (${timeRange}). No further classes scheduled today.${schoolSuffix}`;
        }
      } else {
        const { classesText, subjectsText } = formatAssignmentSummary(assignments);
        title =
          lead === 0
            ? `Period ${slot.periodNum} Started · ${classesText}`
            : `Period ${slot.periodNum} in ${lead} min · ${classesText}`;
        body =
          lead === 0
            ? `${subjectsText} · ${timeRange}`
            : `${subjectsText} · Starts at ${slot.startStr}`;

        const detailLines = assignments.map(a => {
          const suffix =
            a.kind === 'parallel' ? ' (Parallel)' : a.kind === 'rotation' ? ' (Rotation)' : '';
          return `${a.className} — ${a.subject}${suffix}`;
        });
        bigText = `${lead === 0 ? `Period ${slot.periodNum} has started` : `Period ${slot.periodNum} starts in ${lead} minutes`} (${timeRange})\n${detailLines.join('\n')}${schoolSuffix}`;
      }

      alerts.push({
        id: 1000 + dayIndex * 100 + slot.periodIndex,
        calendarDayOfWeek,
        dayIndex,
        periodNum: slot.periodNum,
        hour,
        minute,
        title,
        body,
        bigText,
        subText,
        isFree
      });
    }
  }

  return alerts;
}
