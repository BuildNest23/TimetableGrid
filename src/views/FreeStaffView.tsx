import React, { useMemo, useState } from 'react';
import { useTimetable } from '../context/TimetableContext';
import { useShare } from '../context/ShareContext';
import { useToast } from '../context/ToastContext';
import { createTimetableCanvas } from '../utils/canvasExport';
import { canSaveNativePdf, saveAsPdf, triggerPrint } from '../utils/printUtils';
import { shareSavedDownload } from '../utils/nativeFiles';
import { DAY_NAMES } from '../types/timetable';
import { dateKey } from '../utils/dates';
import { buildFreeStaffDoc } from '../utils/printDocs';
import { Printer, FileDown, Loader2, Download, Share2 } from 'lucide-react';

export const FreeStaffView: React.FC = () => {
  const {
    data,
    updateData,
    getLeavesForDate,
    getTeacherPeriodsOnDay,
    teacherPeriodSummary,
    getTeacherTotalPeriods
  } = useTimetable();
  const { saveCanvasPng, shareCanvasPng } = useShare();
  const toast = useToast();
  const [isExporting, setIsExporting] = useState(false);
  const [isSavingPdf, setIsSavingPdf] = useState(false);
  const showSavePdf = canSaveNativePdf();

  const todayKey = dateKey();
  const dayIdx = useMemo(() => {
    try {
      const [y, m, d] = todayKey.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const map: Record<number, number> = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 0: 6 };
      return map[dt.getDay()] ?? -1;
    } catch {
      return -1;
    }
  }, [todayKey]);

  const onLeaveSet = useMemo(() => new Set(getLeavesForDate(todayKey)), [getLeavesForDate, todayKey]);
  const isDayInWeek = dayIdx >= 0 && dayIdx < data.daysPerWeek;

  const freeStaffPerPeriod = useMemo(() => {
    return data.periods.map((p, pi) => {
      if (!isDayInWeek) {
        return { period: p, pi, freeList: [] };
      }

      const free = data.teachers.filter(t => {
        if (onLeaveSet.has(t)) return false;
        if (!data.freeStaffIncludeNonTeaching && getTeacherTotalPeriods(t) === 0) return false;

        return !data.classes.some(c => {
          const t1 = c[4][pi];
          const s2 = c[5] ? c[5][pi] : null;
          if (s2 && s2.mode === 'same') {
            return (t1 || s2.teacher) === t;
          }
          let s1Active = true;
          if (s2 && s2.mode === 'rotation' && s2.days.includes(dayIdx)) s1Active = false;
          if (t1 === t && s1Active) return true;
          if (s2 && s2.teacher === t) {
            return s2.mode === 'parallel' || s2.days.includes(dayIdx);
          }
          return false;
        });
      });

      return {
        period: p,
        pi,
        freeList: free.map(t => ({
          teacher: t,
          todayLoad: getTeacherPeriodsOnDay(t, dayIdx)
        }))
      };
    });
  }, [
    data.periods,
    data.teachers,
    data.classes,
    data.freeStaffIncludeNonTeaching,
    onLeaveSet,
    dayIdx,
    isDayInWeek,
    getTeacherPeriodsOnDay,
    getTeacherTotalPeriods
  ]);

  const buildFreeHtml = (variant: 'print' | 'png') =>
    buildFreeStaffDoc(
      data,
      {
        dayName: DAY_NAMES[dayIdx] || '',
        dateLabel: todayKey,
        rows: freeStaffPerPeriod.map(r => ({
          period: r.period,
          free: r.freeList.map(x => ({ teacher: x.teacher, load: x.todayLoad }))
        }))
      },
      variant
    );

  const buildPlainText = () => {
    const lines = [
      `${data.schoolName || 'School'} — Free Staff (${DAY_NAMES[dayIdx] || 'Today'}, ${todayKey})`
    ];
    freeStaffPerPeriod.forEach(r => {
      const staff = r.freeList.length
        ? r.freeList.map(x => `${x.teacher} (${x.todayLoad})`).join(', ')
        : 'All busy';
      lines.push(`P${r.period}: ${staff}`);
    });
    return lines.join('\n');
  };

  const handlePrint = () => {
    triggerPrint(buildFreeHtml('print'), {
      orientation: 'portrait',
      printSize: 'm',
      title: `Free Staff by Period - ${todayKey}`
    });
  };

  const handleSavePdf = async () => {
    if (isSavingPdf) return;
    setIsSavingPdf(true);
    try {
      const title = `Free Staff by Period - ${todayKey}`;
      const saved = await saveAsPdf(buildFreeHtml('print'), {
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
      console.error('Free staff PDF export failed:', err);
      toast.error('Could not save Free Staff PDF.');
    } finally {
      setIsSavingPdf(false);
    }
  };

  const handleExportImage = async (share: boolean) => {
    setIsExporting(true);
    try {
      const canvas = await createTimetableCanvas('freestaff', data, {
        teacherPeriodSummary,
        teacherTotalPeriods: getTeacherTotalPeriods,
        getLeavesForDate,
        docHtml: buildFreeHtml('png')
      });
      const fileName = `TimetableGrid-FreeStaff-${todayKey}.png`;
      if (share) {
        await shareCanvasPng({
          canvas,
          fileName,
          title: 'Free Staff by Period',
          fallbackText: buildPlainText()
        });
      } else {
        await saveCanvasPng(canvas, fileName);
      }
    } catch (err) {
      console.error('Free staff image export failed:', err);
      toast.error('Could not export Free Staff image.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-5 border border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight">
              Free Staff by Period
            </h2>
            <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 tabular-nums">
              Available teachers for {DAY_NAMES[dayIdx] || 'today'} · {todayKey}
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
                disabled={isSavingPdf}
                onClick={handleSavePdf}
                className="min-h-[44px] px-3.5 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2C3029] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-50"
                title="Save PDF to Downloads/TimetableGrid"
              >
                {isSavingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                <span>{isSavingPdf ? 'Saving…' : 'PDF'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleExportImage(false)}
              className="min-h-[44px] px-3.5 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2C3029] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleExportImage(true)}
              aria-label="Share free staff"
              className="min-h-[44px] min-w-[44px] px-3 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2C3029] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Share2 className="w-4 h-4" />
              <span className="hidden sm:inline">Share</span>
            </button>
          </div>
        </div>

        <label className="mt-3 min-h-[44px] flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#5C5B55] dark:text-[#A6A59D] cursor-pointer">
          <input
            type="checkbox"
            checked={data.freeStaffIncludeNonTeaching}
            onChange={(e) =>
              updateData(prev => ({ ...prev, freeStaffIncludeNonTeaching: e.target.checked }))
            }
            className="w-4 h-4 rounded accent-[#1B4D3E]"
          />
          <span>Include non-teaching staff (Principal, Physical Education, IT Lab incharge)</span>
        </label>
      </div>

      {/* Free Staff Table */}
      <div className="bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#EFECE5] dark:bg-[#222520] border-b border-[#E2DFD7] dark:border-[#2D302A]">
              <tr>
                <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D] w-36">
                  Period
                </th>
                <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D]">
                  Free Teachers (today&apos;s periods in brackets)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
              {freeStaffPerPeriod.map(r => {
                const pt = data.periodTimes[r.pi];
                return (
                  <tr key={r.period} className="hover:bg-[#F6F5F1]/60 dark:hover:bg-[#222520]/40">
                    <td className="py-3.5 px-4 font-bold text-[#1C1D1A] dark:text-[#ECEBE6] align-top tabular-nums">
                      <div>Period {r.period}</div>
                      {pt?.start && (
                        <div className="text-[11px] font-mono text-[#7C7A72] dark:text-[#82817A] font-normal mt-0.5">
                          {pt.start}{pt.end ? ` – ${pt.end}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-sm leading-relaxed">
                      {r.freeList.length ? (
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {r.freeList.map((item, idx) => (
                            <span key={item.teacher} className="text-[#1C1D1A] dark:text-[#ECEBE6]">
                              <span className="font-semibold">{item.teacher}</span>{' '}
                              <span className="font-mono text-xs text-[#1B4D3E] dark:text-[#6BB68E] tabular-nums">
                                ({item.todayLoad})
                              </span>
                              {idx < r.freeList.length - 1 && (
                                <span className="text-[#C7C3B8] dark:text-[#3A3E36] ml-3">·</span>
                              )}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-[#7C7A72] dark:text-[#82817A]">
                          {isDayInWeek ? 'All teachers busy' : 'Outside school week'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
