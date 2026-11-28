import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  User,
  Bell,
  BellOff,
  Clock,
  Coffee,
  ChevronRight,
  Search,
  X,
  Check,
  Send,
  AlertTriangle,
  Settings,
  BookOpen,
  Calendar,
  ArrowLeftRight
} from 'lucide-react';
import { ActiveTab, DAY_NAMES } from '../types/timetable';
import { useTimetable } from '../context/TimetableContext';
import { useToast } from '../context/ToastContext';
import { useNow } from '../hooks/useNow';
import { useBackClose } from '../hooks/useBackClose';
import { dateKey } from '../utils/dates';
import { getSchoolDayIndex } from '../utils/liveSchedule';
import { formatPeriodsCompact } from '../utils/periodsDW';
import {
  AlertLeadMinutes,
  MyTeacherPrefs,
  buildWeeklyAlertSpecs,
  formatAssignmentSummary,
  formatMinutesDuration,
  getTeacherDaySummary,
  getTeacherInchargeClasses,
  getTeacherLiveFocus,
  getTeacherWeeklyStats,
  hasAnyConfiguredPeriodTimings
} from '../utils/mySchedule';
import {
  NativeAlertStatus,
  getNativeAlertStatus,
  isAndroidPeriodAlertsAvailable,
  loadMyTeacherPrefs,
  openAndroidExactAlarmSettings,
  openAndroidNotificationSettings,
  requestNativeAlertPermission,
  saveMyTeacherPrefs,
  sendTestPeriodAlert,
  syncPeriodAlerts
} from '../utils/periodAlerts';

interface MyScheduleViewProps {
  onNavigate: (tab: ActiveTab) => void;
}

const LEAD_OPTIONS: { value: AlertLeadMinutes; label: string; short: string }[] = [
  { value: 0, label: 'At start', short: 'At start' },
  { value: 2, label: '2 min early', short: '2 min' },
  { value: 5, label: '5 min early', short: '5 min' },
  { value: 10, label: '10 min early', short: '10 min' }
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ME';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const MyScheduleView: React.FC<MyScheduleViewProps> = ({ onNavigate }) => {
  const { data } = useTimetable();
  const toast = useToast();
  const now = useNow(15000);
  const [todayKey, setTodayKey] = useState(() => dateKey());

  const [prefs, setPrefs] = useState<MyTeacherPrefs>(() => loadMyTeacherPrefs());
  const [showPickerModal, setShowPickerModal] = useState(false);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [nativeStatus, setNativeStatus] = useState<NativeAlertStatus | null>(null);

  useBackClose(showPickerModal, () => setShowPickerModal(false));

  const isAndroidNative = useMemo(() => isAndroidPeriodAlertsAvailable(), []);
  const todayDayIndex = useMemo(() => getSchoolDayIndex(now), [now]);
  const workingDayCount = Math.min(Math.max(1, data.daysPerWeek || 5), 7);

  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(() => {
    const todayIdx = getSchoolDayIndex(new Date());
    const count = Math.min(Math.max(1, data.daysPerWeek || 5), 7);
    return todayIdx < count ? todayIdx : 0;
  });

  // Keep selectedDayIndex valid if school daysPerWeek shrinks
  useEffect(() => {
    if (selectedDayIndex >= workingDayCount) {
      setSelectedDayIndex(0);
    }
  }, [selectedDayIndex, workingDayCount]);

  // Refresh todayKey and native permission status when returning to app
  const refreshNativeStatus = useCallback(async () => {
    if (!isAndroidNative) return;
    const status = await getNativeAlertStatus();
    if (status) setNativeStatus(status);
  }, [isAndroidNative]);

  useEffect(() => {
    void refreshNativeStatus();
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        setTodayKey(dateKey());
        void refreshNativeStatus();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [refreshNativeStatus]);

  const activeTeacher = useMemo(() => {
    if (!prefs.teacherName) return '';
    return data.teachers.includes(prefs.teacherName) ? prefs.teacherName : '';
  }, [prefs.teacherName, data.teachers]);

  const hasTimings = useMemo(() => hasAnyConfiguredPeriodTimings(data), [data]);
  const fmtPeriods = useCallback(
    (weekTotal: number) => formatPeriodsCompact(weekTotal, data.daysPerWeek, data.periodsDisplay),
    [data.daysPerWeek, data.periodsDisplay]
  );

  const updatePrefsAndSync = useCallback(
    async (
      nextPrefs: MyTeacherPrefs,
      options?: { showToast?: boolean; customMessage?: string }
    ) => {
      setPrefs(nextPrefs);
      saveMyTeacherPrefs(nextPrefs);
      setIsSyncing(true);
      try {
        const res = await syncPeriodAlerts(data, nextPrefs);
        await refreshNativeStatus();
        if (options?.showToast) {
          if (options.customMessage) {
            toast.success(options.customMessage);
          } else if (nextPrefs.notificationsEnabled) {
            if (res.scheduledCount === 0) {
              toast.info('Alerts enabled. Configure period timings in School Setup to arm reminders.');
            } else if (res.platform === 'android') {
              toast.success(`Period alerts scheduled (${fmtPeriods(res.scheduledCount)})`);
            } else {
              toast.success(`Alert preferences saved (${fmtPeriods(res.scheduledCount)} ready for Android)`);
            }
          } else {
            toast.info('Period notifications turned off');
          }
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [data, fmtPeriods, refreshNativeStatus, toast]
  );

  const handleSelectTeacher = useCallback(
    async (name: string) => {
      setShowPickerModal(false);
      setTeacherSearch('');
      const next: MyTeacherPrefs = { ...prefs, teacherName: name };
      await updatePrefsAndSync(next, {
        showToast: true,
        customMessage: prefs.notificationsEnabled
          ? `Switched to ${name} and updated period alerts`
          : `Showing schedule for ${name}`
      });
    },
    [prefs, updatePrefsAndSync]
  );

  const handleToggleNotifications = useCallback(async () => {
    if (!activeTeacher) return;
    const enabling = !prefs.notificationsEnabled;

    if (enabling) {
      const perm = await requestNativeAlertPermission();
      await refreshNativeStatus();
      if (!perm.granted && isAndroidNative) {
        toast.error('Allow notifications in Android settings to receive period alerts.');
        return;
      }
      if (!hasTimings) {
        await updatePrefsAndSync(
          { ...prefs, teacherName: activeTeacher, notificationsEnabled: true },
          {
            showToast: true,
            customMessage: 'Alerts turned on — add period times in School Setup to arm reminders'
          }
        );
        return;
      }
    }

    await updatePrefsAndSync(
      { ...prefs, teacherName: activeTeacher, notificationsEnabled: enabling },
      { showToast: true }
    );
  }, [activeTeacher, hasTimings, isAndroidNative, prefs, refreshNativeStatus, toast, updatePrefsAndSync]);

  const handleSelectLeadMinutes = useCallback(
    async (lead: AlertLeadMinutes) => {
      if (prefs.leadMinutes === lead) return;
      const next: MyTeacherPrefs = { ...prefs, leadMinutes: lead };
      await updatePrefsAndSync(next, {
        showToast: prefs.notificationsEnabled,
        customMessage:
          lead === 0
            ? 'Alerts will notify right when each period starts'
            : `Alerts updated to notify ${lead} min before each period`
      });
    },
    [prefs, updatePrefsAndSync]
  );

  const handleToggleFreePeriods = useCallback(async () => {
    const next: MyTeacherPrefs = { ...prefs, notifyFreePeriods: !prefs.notifyFreePeriods };
    await updatePrefsAndSync(next, {
      showToast: prefs.notificationsEnabled,
      customMessage: next.notifyFreePeriods
        ? 'Free period notifications included'
        : 'Alerts set to teaching periods only'
    });
  }, [prefs, updatePrefsAndSync]);

  const handleSendTestAlert = useCallback(async () => {
    if (!activeTeacher || isTesting) return;
    setIsTesting(true);
    try {
      const res = await sendTestPeriodAlert(data, { ...prefs, teacherName: activeTeacher });
      await refreshNativeStatus();
      if (res.permissionDenied) {
        toast.error('Notification permission denied. Enable it in Android notification settings.');
      } else if (res.shown) {
        toast.success(
          res.platform === 'android'
            ? 'Test notification sent to your Android status bar'
            : 'Browser test notification sent'
        );
      } else {
        toast.info(`Preview: ${res.title} — ${res.body}`, 5000);
      }
    } finally {
      setIsTesting(false);
    }
  }, [activeTeacher, data, isTesting, prefs, refreshNativeStatus, toast]);

  // Data derived for the selected teacher
  const inchargeClasses = useMemo(
    () => getTeacherInchargeClasses(data, activeTeacher),
    [data, activeTeacher]
  );
  const weeklyStats = useMemo(
    () => getTeacherWeeklyStats(data, activeTeacher),
    [data, activeTeacher]
  );
  const liveFocus = useMemo(
    () => (activeTeacher ? getTeacherLiveFocus(data, activeTeacher, now, todayKey) : null),
    [data, activeTeacher, now, todayKey]
  );

  const isViewingToday = selectedDayIndex === todayDayIndex;
  const daySummary = useMemo(
    () =>
      activeTeacher
        ? getTeacherDaySummary(
            data,
            activeTeacher,
            selectedDayIndex,
            isViewingToday ? todayKey : undefined
          )
        : null,
    [data, activeTeacher, selectedDayIndex, isViewingToday, todayKey]
  );

  const plannedAlerts = useMemo(
    () =>
      activeTeacher
        ? buildWeeklyAlertSpecs(data, { ...prefs, teacherName: activeTeacher })
        : [],
    [data, activeTeacher, prefs]
  );

  const teacherQuickList = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    return data.teachers
      .filter(t => !q || t.toLowerCase().includes(q))
      .map(name => {
        const info = data.teacherInfo?.[name];
        const inc = getTeacherInchargeClasses(data, name);
        const stats = getTeacherWeeklyStats(data, name);
        return { name, info, incharge: inc, weeklyPeriods: stats.weeklyPeriods };
      });
  }, [data, teacherSearch]);

  const activeTeacherInfo = activeTeacher ? data.teacherInfo?.[activeTeacher] : undefined;

  // Empty roster state
  if (data.teachers.length === 0) {
    return (
      <div className="max-w-xl mx-auto py-8">
        <div className="bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] p-6 sm:p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E] flex items-center justify-center mx-auto mb-4">
            <User className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight">
            No Teachers in Roster Yet
          </h2>
          <p className="text-sm text-[#5C5B55] dark:text-[#A6A59D] mt-2 leading-relaxed">
            Add your school&apos;s teachers in Master Data first, then select your name here to see your personal timetable and receive Android period alerts.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('master')}
            className="mt-5 min-h-[44px] px-5 inline-flex items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] text-sm font-semibold hover:opacity-95 transition-opacity"
          >
            <BookOpen className="w-4 h-4" />
            <span>Open Master Data</span>
          </button>
        </div>
      </div>
    );
  }

  // First-time teacher selection state
  if (!activeTeacher) {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-[#E2DFD7] dark:border-[#2D302A]">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E] flex items-center justify-center shrink-0">
                <User className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight">
                  Select Your Teacher Profile
                </h2>
                <p className="text-sm text-[#5C5B55] dark:text-[#A6A59D] mt-1 leading-relaxed">
                  Pick your name to view your daily periods across classes and enable period alerts on this phone. Saved only on this device.
                </p>
              </div>
            </div>

            {data.teachers.length > 5 && (
              <div className="relative mt-4">
                <Search className="w-4 h-4 text-[#7C7A72] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={teacherSearch}
                  onChange={e => setTeacherSearch(e.target.value)}
                  placeholder="Search your name..."
                  className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-[#F6F5F1] dark:bg-[#141613] border border-[#E2DFD7] dark:border-[#2D302A] text-sm text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] focus:outline-none focus:border-[#1B4D3E] dark:focus:border-[#4E9670]"
                />
                {teacherSearch && (
                  <button
                    type="button"
                    onClick={() => setTeacherSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#7C7A72]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="divide-y divide-[#E2DFD7]/80 dark:divide-[#2D302A]/80 max-h-[60vh] overflow-y-auto">
            {teacherQuickList.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#7C7A72]">
                No teacher matched &ldquo;{teacherSearch}&rdquo;.
              </div>
            ) : (
              teacherQuickList.map(item => {
                const metaParts: string[] = [];
                if (item.incharge.length > 0) metaParts.push(`Incharge: ${item.incharge.join(', ')}`);
                if (item.info?.desig) metaParts.push(item.info.desig);
                else if (item.info?.rank) metaParts.push(item.info.rank);
                metaParts.push(fmtPeriods(item.weeklyPeriods));

                return (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => void handleSelectTeacher(item.name)}
                    className="w-full min-h-[58px] px-5 py-3 flex items-center gap-3.5 text-left hover:bg-[#F6F5F1] dark:hover:bg-[#222520] transition-colors"
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#F6F5F1] dark:bg-[#141613] border border-[#E2DFD7] dark:border-[#2D302A] flex items-center justify-center text-xs font-bold text-[#1B4D3E] dark:text-[#6BB68E] shrink-0">
                      {getInitials(item.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
                        {item.name}
                      </div>
                      <div className="text-xs text-[#7C7A72] dark:text-[#82817A] truncate tabular-nums">
                        {metaParts.join(' · ')}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#7C7A72] shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  // Metadata line for selected teacher
  const profileMeta: string[] = [];
  if (inchargeClasses.length > 0) profileMeta.push(`Incharge: ${inchargeClasses.join(', ')}`);
  if (activeTeacherInfo?.desig) profileMeta.push(activeTeacherInfo.desig);
  else if (activeTeacherInfo?.rank) profileMeta.push(activeTeacherInfo.rank);
  profileMeta.push(fmtPeriods(weeklyStats.weeklyPeriods));
  profileMeta.push(`${weeklyStats.uniqueClasses.length} ${weeklyStats.uniqueClasses.length === 1 ? 'class' : 'classes'}`);

  const currentActivePeriodIndex =
    liveFocus?.kind === 'teaching_now' || liveFocus?.kind === 'free_now'
      ? liveFocus.currentItem?.periodIndex
      : undefined;

  const isNotificationsDeniedOnAndroid =
    isAndroidNative &&
    prefs.notificationsEnabled &&
    nativeStatus !== null &&
    !nativeStatus.notificationsGranted;

  const showExactAlarmNotice =
    isAndroidNative &&
    prefs.notificationsEnabled &&
    nativeStatus !== null &&
    nativeStatus.notificationsGranted &&
    !nativeStatus.exactAlarmAllowed;

  return (
    <div className="space-y-5">
      {/* Compact Teacher Identity Bar */}
      <section className="bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E] flex items-center justify-center font-bold text-sm tracking-tight shrink-0">
            {getInitials(activeTeacher)}
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight truncate">
              {activeTeacher}
            </h2>
            <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] truncate tabular-nums">
              {profileMeta.join(' · ')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setTeacherSearch('');
            setShowPickerModal(true);
          }}
          className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] bg-[#F6F5F1] dark:bg-[#141613] text-xs font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] hover:bg-[#ECEAE3] dark:hover:bg-[#222520] transition-colors shrink-0"
        >
          <ArrowLeftRight className="w-3.5 h-3.5 text-[#5C5B55] dark:text-[#A6A59D]" />
          <span>Switch</span>
        </button>
      </section>

      {/* Main Responsive Workspace: Primary Schedule + Secondary Alert Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* PRIMARY COLUMN */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-5 min-w-0">
          {/* Live "Right Now / Up Next" Focal Card */}
          {liveFocus && (
            <section
              className={`rounded-2xl border p-5 transition-colors ${
                liveFocus.kind === 'teaching_now'
                  ? 'bg-[#1B4D3E] dark:bg-[#17362A] border-[#1B4D3E] dark:border-[#2B5A47] text-white'
                  : 'bg-white dark:bg-[#1A1C19] border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6]'
              }`}
            >
              {liveFocus.kind === 'teaching_now' && liveFocus.currentItem ? (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-white/80 tabular-nums">
                    <span>Now Teaching · {liveFocus.currentItem.label}</span>
                    <span>{liveFocus.remainingMinutes} min left</span>
                  </div>

                  <div>
                    <div className="text-2xl sm:text-[26px] font-bold tracking-tight leading-tight">
                      {liveFocus.headline}
                    </div>
                    <div className="text-sm text-white/85 mt-1 tabular-nums">
                      {liveFocus.detail}
                    </div>
                    {liveFocus.currentItem.assignments.length > 1 && (
                      <div className="mt-2.5 pt-2.5 border-t border-white/15 space-y-1">
                        {liveFocus.currentItem.assignments.map((a, idx) => (
                          <div key={`${a.className}-${idx}`} className="text-xs text-white/90">
                            <span className="font-semibold">{a.className}</span>
                            {' — '}
                            <span>{a.subject}</span>
                            {a.kind === 'parallel' && <span className="text-white/70"> · Parallel</span>}
                            {a.kind === 'rotation' && <span className="text-white/70"> · Rotation</span>}
                            {a.kind === 'substitute' && (
                              <span className="text-[#FDE6B6]"> · Covering {a.coveringFor}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Period Progress Track */}
                  <div className="h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-white transition-all duration-500"
                      style={{ width: `${liveFocus.progressPercent}%` }}
                    />
                  </div>

                  <div className="text-xs text-white/80 tabular-nums">
                    {liveFocus.nextTeachingItem ? (
                      <>
                        Up next · {liveFocus.nextTeachingItem.label} ·{' '}
                        <span className="font-semibold text-white">
                          {formatAssignmentSummary(liveFocus.nextTeachingItem.assignments).classesText}
                        </span>
                        {' '}({formatAssignmentSummary(liveFocus.nextTeachingItem.assignments).subjectsText}) at{' '}
                        {liveFocus.nextTeachingItem.startStr}
                      </>
                    ) : (
                      'Last teaching period for today'
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-[#1B4D3E] dark:text-[#6BB68E] tabular-nums">
                    <span>
                      {liveFocus.kind === 'free_now'
                        ? 'Current Slot · Free'
                        : liveFocus.kind === 'break_now'
                        ? 'Current Slot · Break'
                        : liveFocus.kind === 'assembly_now'
                        ? 'Current Slot · Assembly'
                        : liveFocus.kind === 'passing'
                        ? 'Period Transition'
                        : liveFocus.kind === 'before_school'
                        ? 'Upcoming Day'
                        : liveFocus.kind === 'after_school'
                        ? 'Day Summary'
                        : liveFocus.kind === 'weekend'
                        ? 'Off Day'
                        : 'Live Schedule'}
                    </span>
                    {liveFocus.remainingMinutes > 0 &&
                      (liveFocus.kind === 'free_now' ||
                        liveFocus.kind === 'break_now' ||
                        liveFocus.kind === 'assembly_now') && (
                        <span>{liveFocus.remainingMinutes} min left</span>
                      )}
                  </div>

                  <div>
                    <div className="text-xl sm:text-2xl font-bold tracking-tight leading-snug">
                      {liveFocus.headline}
                    </div>
                    <p className="text-sm text-[#5C5B55] dark:text-[#A6A59D] mt-1 tabular-nums">
                      {liveFocus.detail}
                    </p>
                  </div>

                  {(liveFocus.kind === 'free_now' ||
                    liveFocus.kind === 'break_now' ||
                    liveFocus.kind === 'assembly_now') && (
                    <div className="h-1.5 w-full rounded-full bg-[#EFECE5] dark:bg-[#252823] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#1B4D3E] dark:bg-[#4E9670] transition-all duration-500"
                        style={{ width: `${liveFocus.progressPercent}%` }}
                      />
                    </div>
                  )}

                  {liveFocus.nextTeachingItem && (
                    <div className="rounded-xl bg-[#F6F5F1] dark:bg-[#141613] border border-[#E2DFD7]/80 dark:border-[#2D302A]/80 px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#7C7A72] dark:text-[#82817A] tabular-nums">
                          Next Class
                          {liveFocus.untilNextTeachingMinutes !== null
                            ? ` · in ${formatMinutesDuration(liveFocus.untilNextTeachingMinutes)}`
                            : ''}
                        </div>
                        <div className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6] mt-0.5 truncate">
                          {liveFocus.nextTeachingItem.label} ·{' '}
                          {formatAssignmentSummary(liveFocus.nextTeachingItem.assignments).classesText}
                        </div>
                        <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] truncate tabular-nums">
                          {formatAssignmentSummary(liveFocus.nextTeachingItem.assignments).subjectsText} ·{' '}
                          {liveFocus.nextTeachingItem.startStr} – {liveFocus.nextTeachingItem.endStr}
                        </div>
                      </div>
                      <Clock className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
                    </div>
                  )}

                  {liveFocus.kind === 'no_timings' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('settings')}
                      className="min-h-[44px] px-4 inline-flex items-center gap-2 rounded-xl bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] text-xs font-semibold hover:opacity-95 transition-opacity"
                    >
                      <Settings className="w-4 h-4" />
                      <span>Set Period Timings in School Setup</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Day Switcher & Full Period-by-Period Schedule */}
          {daySummary && (
            <section className="bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-[#E2DFD7] dark:border-[#2D302A] space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight">
                        {daySummary.dayName} Schedule
                      </h3>
                      {isViewingToday && (
                        <span className="text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E]">
                          · Today
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#7C7A72] dark:text-[#82817A] mt-0.5 tabular-nums">
                      {daySummary.teachingCount} teaching · {daySummary.freeCount} free
                      {daySummary.substituteCount > 0 ? ` · ${daySummary.substituteCount} cover` : ''}
                      {daySummary.isFridayTimings ? ' · Friday timings' : ''}
                    </p>
                  </div>

                  {!isViewingToday && todayDayIndex < workingDayCount && (
                    <button
                      type="button"
                      onClick={() => setSelectedDayIndex(todayDayIndex)}
                      className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] bg-[#E6F0EC] dark:bg-[#192C23] hover:opacity-90 transition-opacity shrink-0"
                    >
                      Jump to Today
                    </button>
                  )}
                </div>

                {/* Working Days Selector */}
                <div
                  className="grid gap-1.5"
                  style={{ gridTemplateColumns: `repeat(${workingDayCount}, minmax(0, 1fr))` }}
                  role="tablist"
                  aria-label="Select school day"
                >
                  {Array.from({ length: workingDayCount }, (_, dIdx) => {
                    const name = DAY_NAMES[dIdx] || `D${dIdx + 1}`;
                    const short = name.slice(0, 3);
                    const isSelected = dIdx === selectedDayIndex;
                    const isToday = dIdx === todayDayIndex;
                    return (
                      <button
                        key={dIdx}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setSelectedDayIndex(dIdx)}
                        className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center text-xs transition-colors ${
                          isSelected
                            ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] font-bold'
                            : 'bg-[#F6F5F1] dark:bg-[#141613] text-[#5C5B55] dark:text-[#A6A59D] font-medium hover:bg-[#ECEAE3] dark:hover:bg-[#222520]'
                        }`}
                      >
                        <span>{short}</span>
                        {isToday && (
                          <span
                            className={`mt-0.5 h-1 w-3 rounded-full ${
                              isSelected ? 'bg-white/80 dark:bg-[#0B1610]/70' : 'bg-[#1B4D3E] dark:bg-[#6BB68E]'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Chronological Period List */}
              <div className="divide-y divide-[#E2DFD7]/80 dark:divide-[#2D302A]/80">
                {daySummary.items.map((item, idx) => {
                  if (item.kind === 'assembly' || item.kind === 'break') {
                    const timeRange =
                      item.startStr || item.endStr
                        ? `${item.startStr || '—'} – ${item.endStr || '—'}`
                        : '';
                    return (
                      <div
                        key={`${item.kind}-${idx}`}
                        className="px-4 sm:px-5 py-2.5 bg-[#F6F5F1]/80 dark:bg-[#141613]/80 flex items-center justify-between gap-3 text-xs text-[#5C5B55] dark:text-[#A6A59D]"
                      >
                        <div className="flex items-center gap-2 font-semibold uppercase tracking-[0.04em]">
                          {item.kind === 'break' ? (
                            <Coffee className="w-3.5 h-3.5 text-[#7C7A72]" />
                          ) : (
                            <Calendar className="w-3.5 h-3.5 text-[#7C7A72]" />
                          )}
                          <span>{item.label}</span>
                        </div>
                        {timeRange && <span className="tabular-nums">{timeRange}</span>}
                      </div>
                    );
                  }

                  const isNowRow =
                    isViewingToday &&
                    currentActivePeriodIndex !== undefined &&
                    item.periodIndex === currentActivePeriodIndex;

                  const timeText =
                    item.startStr && item.endStr
                      ? `${item.startStr} – ${item.endStr}`
                      : item.startStr || '';

                  return (
                    <div
                      key={`period-${item.periodIndex}`}
                      className={`px-4 sm:px-5 py-3.5 flex items-start gap-3.5 sm:gap-4 transition-colors ${
                        isNowRow
                          ? 'bg-[#E6F0EC]/70 dark:bg-[#192C23]/80'
                          : ''
                      }`}
                    >
                      {/* Period Number + Time Rail */}
                      <div className="w-[88px] sm:w-[118px] shrink-0 pt-0.5 tabular-nums">
                        <div
                          className={`text-sm font-bold leading-tight ${
                            isNowRow
                              ? 'text-[#1B4D3E] dark:text-[#6BB68E]'
                              : item.isFree
                              ? 'text-[#7C7A72] dark:text-[#82817A]'
                              : 'text-[#1C1D1A] dark:text-[#ECEBE6]'
                          }`}
                        >
                          Period {item.periodNum}
                        </div>
                        <div className="text-[11px] text-[#7C7A72] dark:text-[#82817A] mt-0.5">
                          {timeText || 'No timing'}
                        </div>
                      </div>

                      {/* Class & Subject Details */}
                      <div className="min-w-0 flex-1">
                        {item.isFree ? (
                          <div className="text-sm text-[#7C7A72] dark:text-[#82817A] py-0.5">
                            Free period
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {item.assignments.map((asg, aIdx) => (
                              <div key={`${asg.className}-${aIdx}`} className="min-w-0">
                                <div className="text-[15px] font-bold text-[#1C1D1A] dark:text-[#ECEBE6] leading-snug break-words">
                                  {asg.className}
                                </div>
                                <div className="text-xs sm:text-sm text-[#5C5B55] dark:text-[#A6A59D] leading-snug break-words">
                                  <span>{asg.subject}</span>
                                  {asg.kind === 'rotation' && (
                                    <span className="text-[#1B4D3E] dark:text-[#6BB68E] font-medium">
                                      {' '}· Rotation
                                    </span>
                                  )}
                                  {asg.kind === 'parallel' && (
                                    <span className="text-[#1B4D3E] dark:text-[#6BB68E] font-medium">
                                      {' '}· Parallel
                                    </span>
                                  )}
                                  {asg.kind === 'substitute' && (
                                    <span className="text-[#A05C17] dark:text-[#E5A75E] font-medium">
                                      {' '}· Substitute cover for {asg.coveringFor}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {isNowRow && (
                        <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#1B4D3E] dark:text-[#6BB68E] shrink-0 pt-1">
                          Now
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* SECONDARY COLUMN: Android Period Notifications + Weekly Classes */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-5 min-w-0">
          {/* Android Period Notifications Card */}
          <section className="bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  prefs.notificationsEnabled
                    ? 'bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E]'
                    : 'bg-[#F6F5F1] dark:bg-[#141613] text-[#7C7A72] dark:text-[#82817A]'
                }`}
              >
                {prefs.notificationsEnabled ? (
                  <Bell className="w-5 h-5" />
                ) : (
                  <BellOff className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight">
                  Period Notifications
                </h3>
                <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 leading-relaxed">
                  Get an Android notification when your period begins, showing the period number, class, and subject.
                </p>
              </div>
            </div>

            {/* Master Enable Switch */}
            <div className="pt-3 border-t border-[#E2DFD7]/80 dark:border-[#2D302A]/80 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6]">
                  Enable Android alerts
                </div>
                <div className="text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums">
                  {prefs.notificationsEnabled
                    ? hasTimings
                      ? `Active · ${fmtPeriods(plannedAlerts.length)}`
                      : 'Waiting for period timings'
                    : 'Off on this device'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.notificationsEnabled}
                aria-label="Enable Android period alerts"
                disabled={isSyncing}
                onClick={() => void handleToggleNotifications()}
                className="min-h-[44px] min-w-[52px] flex items-center justify-end focus:outline-none disabled:opacity-50"
              >
                <span
                  className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                    prefs.notificationsEnabled
                      ? 'bg-[#1B4D3E] dark:bg-[#4E9670]'
                      : 'bg-[#D6D3CB] dark:bg-[#353932]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      prefs.notificationsEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            </div>

            {/* Lead-Time Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1C1D1A] dark:text-[#ECEBE6]">
                  Notify me
                </span>
                <span className="text-[#7C7A72] dark:text-[#82817A]">
                  {prefs.leadMinutes === 0
                    ? 'When period starts'
                    : `${prefs.leadMinutes} min before start`}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Notification lead time">
                {LEAD_OPTIONS.map(opt => {
                  const selected = prefs.leadMinutes === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => void handleSelectLeadMinutes(opt.value)}
                      className={`min-h-[44px] px-1.5 rounded-xl text-xs font-semibold transition-colors tabular-nums ${
                        selected
                          ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610]'
                          : 'bg-[#F6F5F1] dark:bg-[#141613] text-[#5C5B55] dark:text-[#A6A59D] border border-[#E2DFD7]/80 dark:border-[#2D302A]/80 hover:bg-[#ECEAE3] dark:hover:bg-[#222520]'
                      }`}
                    >
                      {opt.short}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Free-Period Notification Toggle */}
            <div className="pt-3 border-t border-[#E2DFD7]/80 dark:border-[#2D302A]/80 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#1C1D1A] dark:text-[#ECEBE6]">
                  Also notify on free periods
                </div>
                <div className="text-xs text-[#7C7A72] dark:text-[#82817A]">
                  Off by default · teaching periods only
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.notifyFreePeriods}
                aria-label="Also notify on free periods"
                disabled={isSyncing}
                onClick={() => void handleToggleFreePeriods()}
                className="min-h-[44px] min-w-[52px] flex items-center justify-end focus:outline-none disabled:opacity-50"
              >
                <span
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    prefs.notifyFreePeriods
                      ? 'bg-[#1B4D3E] dark:bg-[#4E9670]'
                      : 'bg-[#D6D3CB] dark:bg-[#353932]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      prefs.notifyFreePeriods ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            </div>

            {/* Contextual Readiness Notices */}
            {!hasTimings && (
              <div className="rounded-xl bg-[#FDF5E6] dark:bg-[#292013] border border-[#EED7AE] dark:border-[#4A381D] p-3.5 space-y-2.5">
                <div className="flex items-start gap-2.5 text-xs text-[#7A4B0E] dark:text-[#E9BE7E]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Period start and end times are not configured yet. Add them in School Setup so Android knows when to alert you.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="min-h-[40px] w-full rounded-lg bg-[#1C1D1A] dark:bg-[#ECEBE6] text-white dark:text-[#111210] text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Configure Period Timings
                </button>
              </div>
            )}

            {isNotificationsDeniedOnAndroid && (
              <div className="rounded-xl bg-[#FDF2F2] dark:bg-[#2B1717] border border-[#F2C6C6] dark:border-[#4C2626] p-3.5 space-y-2.5">
                <div className="flex items-start gap-2.5 text-xs text-[#9B2C2C] dark:text-[#F09B9B]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Notifications are currently blocked for TimetableGrid in Android settings.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void openAndroidNotificationSettings()}
                  className="min-h-[40px] w-full rounded-lg bg-[#9B2C2C] text-white text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Open Notification Settings
                </button>
              </div>
            )}

            {showExactAlarmNotice && (
              <div className="rounded-xl bg-[#F6F5F1] dark:bg-[#141613] border border-[#E2DFD7] dark:border-[#2D302A] p-3.5 space-y-2">
                <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed">
                  Exact alarm permission is not enabled on this Android version. Alerts will still fire, or allow exact timing for bell-accurate delivery.
                </p>
                <button
                  type="button"
                  onClick={() => void openAndroidExactAlarmSettings()}
                  className="min-h-[40px] w-full rounded-lg border border-[#E2DFD7] dark:border-[#2D302A] bg-white dark:bg-[#1A1C19] text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] hover:bg-[#ECEAE3] dark:hover:bg-[#222520] transition-colors"
                >
                  Allow Exact Alarm Timing
                </button>
              </div>
            )}

            {!isAndroidNative && (
              <p className="text-[11px] text-[#7C7A72] dark:text-[#82817A] leading-relaxed">
                Background period alarms run automatically in the TimetableGrid Android app and survive device restarts.
              </p>
            )}

            {/* Send Test Alert Button */}
            <button
              type="button"
              onClick={() => void handleSendTestAlert()}
              disabled={isTesting}
              className="w-full min-h-[44px] px-4 rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] bg-[#F6F5F1] dark:bg-[#141613] hover:bg-[#ECEAE3] dark:hover:bg-[#222520] text-xs font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5 text-[#1B4D3E] dark:text-[#6BB68E]" />
              <span>{isTesting ? 'Sending test alert...' : 'Send Test Notification'}</span>
            </button>
          </section>

          {/* Classes Overview Card */}
          <section className="bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2DFD7] dark:border-[#2D302A] flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight">
                My Classes
              </h3>
              <span className="text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums">
                {fmtPeriods(weeklyStats.weeklyPeriods)} · {weeklyStats.uniqueClasses.length}{' '}
                {weeklyStats.uniqueClasses.length === 1 ? 'class' : 'classes'}
              </span>
            </div>

            {weeklyStats.classBreakdown.length === 0 ? (
              <div className="p-5 text-xs text-[#7C7A72] dark:text-[#82817A] text-center">
                No regular periods assigned to {activeTeacher} yet.
              </div>
            ) : (
              <div className="divide-y divide-[#E2DFD7]/80 dark:divide-[#2D302A]/80">
                {weeklyStats.classBreakdown.map(row => (
                  <div
                    key={row.className}
                    className="px-5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
                        {row.className}
                      </div>
                      <div className="text-xs text-[#7C7A72] dark:text-[#82817A] truncate">
                        {row.subjects.join(' · ') || 'Assigned class'}
                      </div>
                    </div>
                    <div className="text-xs font-bold text-[#1B4D3E] dark:text-[#6BB68E] tabular-nums shrink-0">
                      {fmtPeriods(row.periodsPerWeek)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Portaled Teacher Switcher Modal */}
      {typeof document !== 'undefined' &&
        showPickerModal &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] sm:p-4"
            onClick={() => setShowPickerModal(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Select your teacher profile"
              className="w-full sm:max-w-md max-h-[85dvh] flex flex-col bg-white dark:bg-[#1A1C19] rounded-t-2xl sm:rounded-2xl border-t sm:border border-[#E2DFD7] dark:border-[#2D302A] pb-safe shadow-2xl overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="pt-2.5 pb-1 flex justify-center sm:hidden">
                <div className="w-10 h-1 bg-[#D6D3CB] dark:bg-[#3A3E36] rounded-full" />
              </div>

              <div className="flex items-center justify-between px-5 py-3 border-b border-[#E2DFD7] dark:border-[#2D302A]">
                <div>
                  <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
                    Select Teacher
                  </h3>
                  <p className="text-xs text-[#7C7A72] dark:text-[#82817A]">
                    Choose which teacher schedule to follow on this device
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPickerModal(false)}
                  aria-label="Close"
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] rounded-xl"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {data.teachers.length > 5 && (
                <div className="px-4 pt-3 pb-2 border-b border-[#E2DFD7]/60 dark:border-[#2D302A]/60">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#7C7A72] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={teacherSearch}
                      onChange={e => setTeacherSearch(e.target.value)}
                      placeholder="Search teachers..."
                      className="w-full min-h-[44px] pl-10 pr-9 rounded-xl bg-[#F6F5F1] dark:bg-[#141613] border border-[#E2DFD7] dark:border-[#2D302A] text-sm text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] focus:outline-none focus:border-[#1B4D3E] dark:focus:border-[#4E9670]"
                    />
                    {teacherSearch && (
                      <button
                        type="button"
                        onClick={() => setTeacherSearch('')}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#7C7A72]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="divide-y divide-[#E2DFD7]/80 dark:divide-[#2D302A]/80 overflow-y-auto flex-1">
                {teacherQuickList.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#7C7A72]">
                    No teacher matched &ldquo;{teacherSearch}&rdquo;.
                  </div>
                ) : (
                  teacherQuickList.map(item => {
                    const isCurrent = item.name === activeTeacher;
                    const meta: string[] = [];
                    if (item.incharge.length > 0) meta.push(`Incharge: ${item.incharge.join(', ')}`);
                    meta.push(fmtPeriods(item.weeklyPeriods));
                    return (
                      <button
                        key={item.name}
                        type="button"
                        onClick={() => void handleSelectTeacher(item.name)}
                        className={`w-full min-h-[56px] px-5 py-3 flex items-center gap-3 text-left transition-colors ${
                          isCurrent
                            ? 'bg-[#E6F0EC] dark:bg-[#192C23]'
                            : 'hover:bg-[#F6F5F1] dark:hover:bg-[#222520]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-sm font-bold truncate ${
                              isCurrent
                                ? 'text-[#1B4D3E] dark:text-[#6BB68E]'
                                : 'text-[#1C1D1A] dark:text-[#ECEBE6]'
                            }`}
                          >
                            {item.name}
                          </div>
                          <div className="text-xs text-[#7C7A72] dark:text-[#82817A] truncate tabular-nums">
                            {meta.join(' · ')}
                          </div>
                        </div>
                        {isCurrent && (
                          <Check className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
