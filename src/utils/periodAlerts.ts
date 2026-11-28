import { Capacitor, registerPlugin } from '@capacitor/core';
import { TimetableData } from '../types/timetable';
import {
  AlertLeadMinutes,
  MyTeacherPrefs,
  ScheduledPeriodAlert,
  buildWeeklyAlertSpecs,
  formatAssignmentSummary,
  getTeacherDaySummary
} from './mySchedule';
import { getSchoolDayIndex } from './liveSchedule';
import { dateKey } from './dates';

export const MY_TEACHER_PREFS_KEY = 'utMyTeacherPrefs';
export const MY_PREFS_CHANGED_EVENT = 'ut-my-prefs-changed';

export const DEFAULT_MY_TEACHER_PREFS: MyTeacherPrefs = {
  teacherName: '',
  notificationsEnabled: false,
  leadMinutes: 0,
  notifyFreePeriods: false
};

export interface NativeAlertStatus {
  notificationsGranted: boolean;
  exactAlarmAllowed: boolean;
  apiLevel: number;
  enabled: boolean;
  scheduledCount: number;
}

interface TimetableAlertsNativePlugin {
  getStatus(): Promise<NativeAlertStatus>;
  requestPermission(): Promise<{ granted: boolean; exactAlarmAllowed: boolean }>;
  syncSchedule(options: {
    enabled: boolean;
    alerts: ScheduledPeriodAlert[];
  }): Promise<{ scheduledCount: number; exactAlarmAllowed: boolean }>;
  cancelAll(): Promise<{ scheduledCount: number }>;
  sendTestNotification(options: {
    title: string;
    body: string;
    bigText?: string;
    subText?: string;
  }): Promise<{ shown: boolean }>;
  openExactAlarmSettings(): Promise<void>;
  openNotificationSettings(): Promise<void>;
}

const TimetableAlertsNative = registerPlugin<TimetableAlertsNativePlugin>('TimetableAlerts');

export function isAndroidPeriodAlertsAvailable(): boolean {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('TimetableAlerts')
  );
}

function normalizeLeadMinutes(val: unknown): AlertLeadMinutes {
  if (val === 2 || val === 5 || val === 10) return val;
  return 0;
}

export function loadMyTeacherPrefs(): MyTeacherPrefs {
  try {
    const raw = localStorage.getItem(MY_TEACHER_PREFS_KEY);
    if (!raw) return { ...DEFAULT_MY_TEACHER_PREFS };
    const parsed = JSON.parse(raw) as Partial<MyTeacherPrefs>;
    return {
      teacherName: typeof parsed.teacherName === 'string' ? parsed.teacherName : '',
      notificationsEnabled: Boolean(parsed.notificationsEnabled),
      leadMinutes: normalizeLeadMinutes(parsed.leadMinutes),
      notifyFreePeriods: Boolean(parsed.notifyFreePeriods)
    };
  } catch {
    return { ...DEFAULT_MY_TEACHER_PREFS };
  }
}

export function saveMyTeacherPrefs(prefs: MyTeacherPrefs): void {
  try {
    localStorage.setItem(MY_TEACHER_PREFS_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent<MyTeacherPrefs>(MY_PREFS_CHANGED_EVENT, { detail: prefs }));
  } catch (err) {
    console.warn('Could not persist my teacher preferences:', err);
  }
}

export async function getNativeAlertStatus(): Promise<NativeAlertStatus | null> {
  if (!isAndroidPeriodAlertsAvailable()) return null;
  try {
    return await TimetableAlertsNative.getStatus();
  } catch (err) {
    console.warn('TimetableAlerts.getStatus failed:', err);
    return null;
  }
}

export async function requestNativeAlertPermission(): Promise<{
  granted: boolean;
  exactAlarmAllowed: boolean;
}> {
  if (isAndroidPeriodAlertsAvailable()) {
    try {
      return await TimetableAlertsNative.requestPermission();
    } catch (err) {
      console.warn('TimetableAlerts.requestPermission failed:', err);
      return { granted: false, exactAlarmAllowed: false };
    }
  }

  // Web browser fallback using standard Notification API if supported
  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      if (Notification.permission === 'granted') {
        return { granted: true, exactAlarmAllowed: true };
      }
      if (Notification.permission === 'denied') {
        return { granted: false, exactAlarmAllowed: true };
      }
      const res = await Notification.requestPermission();
      return { granted: res === 'granted', exactAlarmAllowed: true };
    } catch {
      return { granted: true, exactAlarmAllowed: true };
    }
  }

  return { granted: true, exactAlarmAllowed: true };
}

export interface SyncAlertsResult {
  scheduledCount: number;
  exactAlarmAllowed: boolean;
  platform: 'android' | 'web';
}

/**
 * Synchronizes weekly period notifications with Android's native AlarmManager
 * (or computes the count on web preview).
 */
export async function syncPeriodAlerts(
  data: TimetableData,
  prefs: MyTeacherPrefs
): Promise<SyncAlertsResult> {
  const teacherExists = Boolean(prefs.teacherName && data.teachers.includes(prefs.teacherName));
  const alerts = prefs.notificationsEnabled && teacherExists ? buildWeeklyAlertSpecs(data, prefs) : [];

  if (!isAndroidPeriodAlertsAvailable()) {
    return {
      scheduledCount: alerts.length,
      exactAlarmAllowed: true,
      platform: 'web'
    };
  }

  try {
    if (!prefs.notificationsEnabled || alerts.length === 0) {
      await TimetableAlertsNative.cancelAll();
      const status = await getNativeAlertStatus();
      return {
        scheduledCount: 0,
        exactAlarmAllowed: status?.exactAlarmAllowed ?? true,
        platform: 'android'
      };
    }

    const res = await TimetableAlertsNative.syncSchedule({
      enabled: true,
      alerts
    });
    return {
      scheduledCount: res.scheduledCount,
      exactAlarmAllowed: res.exactAlarmAllowed,
      platform: 'android'
    };
  } catch (err) {
    console.warn('TimetableAlerts.syncSchedule failed:', err);
    return {
      scheduledCount: 0,
      exactAlarmAllowed: true,
      platform: 'android'
    };
  }
}

export async function openAndroidExactAlarmSettings(): Promise<void> {
  if (!isAndroidPeriodAlertsAvailable()) return;
  try {
    await TimetableAlertsNative.openExactAlarmSettings();
  } catch (err) {
    console.warn('Could not open exact alarm settings:', err);
  }
}

export async function openAndroidNotificationSettings(): Promise<void> {
  if (!isAndroidPeriodAlertsAvailable()) return;
  try {
    await TimetableAlertsNative.openNotificationSettings();
  } catch (err) {
    console.warn('Could not open notification settings:', err);
  }
}

export interface TestAlertResult {
  shown: boolean;
  platform: 'android' | 'web';
  title: string;
  body: string;
  permissionDenied?: boolean;
}

/**
 * Fires an immediate sample period notification using the teacher's actual class & subject
 * so they can verify how alerts appear and sound on Android.
 */
export async function sendTestPeriodAlert(
  data: TimetableData,
  prefs: MyTeacherPrefs
): Promise<TestAlertResult> {
  const now = new Date();
  const todayIdx = getSchoolDayIndex(now);
  const summary = getTeacherDaySummary(data, prefs.teacherName, todayIdx, dateKey(now));
  const samplePeriod =
    summary.periodItems.find(item => !item.isFree) ||
    (() => {
      for (let d = 0; d < Math.min(data.daysPerWeek || 5, 7); d++) {
        const s = getTeacherDaySummary(data, prefs.teacherName, d);
        const found = s.periodItems.find(it => !it.isFree);
        if (found) return found;
      }
      return undefined;
    })();

  const lead = prefs.leadMinutes || 0;
  let title: string;
  let body: string;
  let bigText: string;
  let subText = 'Test Period Alert';

  if (samplePeriod && !samplePeriod.isFree) {
    const { classesText, subjectsText } = formatAssignmentSummary(samplePeriod.assignments);
    const timeText =
      samplePeriod.startStr && samplePeriod.endStr
        ? `${samplePeriod.startStr} – ${samplePeriod.endStr}`
        : 'Configured Period Time';
    title =
      lead === 0
        ? `Period ${samplePeriod.periodNum} Started · ${classesText}`
        : `Period ${samplePeriod.periodNum} in ${lead} min · ${classesText}`;
    body = `${subjectsText} · ${timeText}`;
    bigText = `${title}\n${subjectsText} (${timeText})${data.schoolName ? `\n${data.schoolName}` : ''}`;
    subText = `Test · ${prefs.teacherName}`;
  } else {
    title = lead === 0 ? 'Period 1 Started · 10th Science' : `Period 1 in ${lead} min · 10th Science`;
    body = 'Mathematics · 08:00 – 08:40';
    bigText = `Sample period notification for ${prefs.teacherName || 'Teacher'}.\nWhen periods are assigned with timings, alerts show your exact class and subject.`;
    subText = 'TimetableGrid Test';
  }

  if (isAndroidPeriodAlertsAvailable()) {
    const perm = await requestNativeAlertPermission();
    if (!perm.granted) {
      return { shown: false, platform: 'android', title, body, permissionDenied: true };
    }
    try {
      const res = await TimetableAlertsNative.sendTestNotification({
        title,
        body,
        bigText,
        subText
      });
      return { shown: res.shown, platform: 'android', title, body };
    } catch (err) {
      console.warn('TimetableAlerts.sendTestNotification failed:', err);
      return { shown: false, platform: 'android', title, body };
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      let permission = Notification.permission;
      if (permission === 'default') {
        permission = await Notification.requestPermission();
      }
      if (permission === 'granted') {
        new Notification(title, { body });
        return { shown: true, platform: 'web', title, body };
      }
    } catch {
      // Fall through to in-app toast preview
    }
  }

  return { shown: false, platform: 'web', title, body };
}
