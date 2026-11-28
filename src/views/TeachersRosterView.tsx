import React, { useState } from 'react';
import { useTimetable } from '../context/TimetableContext';
import { useShare } from '../context/ShareContext';
import { useToast } from '../context/ToastContext';
import { createTimetableCanvas } from '../utils/canvasExport';
import { canSaveNativePdf, saveAsPdf, triggerPrint } from '../utils/printUtils';
import { shareSavedDownload } from '../utils/nativeFiles';
import { Printer, FileDown, Loader2, Download, Share2 } from 'lucide-react';
import { formatPeriodsDW, periodsHeading } from '../utils/periodsDW';
import { buildRosterDoc } from '../utils/printDocs';

export const TeachersRosterView: React.FC = () => {
  const {
    data,
    getTeacherTotalPeriods,
    teacherPeriodSummary,
    getLeavesForDate
  } = useTimetable();
  const { saveCanvasPng, shareCanvasPng } = useShare();
  const toast = useToast();
  const [isExporting, setIsExporting] = useState(false);
  const [isSavingPdf, setIsSavingPdf] = useState(false);
  const showSavePdf = canSaveNativePdf();

  const stamp = new Date().toISOString().slice(0, 10);

  const handlePrint = () => {
    const content = buildRosterDoc(data, getTeacherTotalPeriods, 'print');
    triggerPrint(content, {
      orientation: 'portrait',
      printSize: 'm',
      title: `Teachers Roster - ${stamp}`
    });
  };

  const handleSavePdf = async () => {
    if (isSavingPdf) return;
    setIsSavingPdf(true);
    try {
      const content = buildRosterDoc(data, getTeacherTotalPeriods, 'print');
      const title = `Teachers Roster - ${stamp}`;
      const saved = await saveAsPdf(content, {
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
      console.error('Roster PDF export failed:', err);
      toast.error('Could not save Teachers Roster PDF.');
    } finally {
      setIsSavingPdf(false);
    }
  };

  const buildPlainText = () => {
    const lines = [`${data.schoolName || 'School'} — Teachers Roster (${data.teachers.length})`];
    data.teachers.forEach((t, i) => {
      const info = data.teacherInfo[t] || { qual: '', rank: '', desig: '' };
      const meta = [info.rank, info.qual, info.desig].filter(Boolean).join(' · ');
      const load = formatPeriodsDW(getTeacherTotalPeriods(t), data.daysPerWeek, data.periodsDisplay);
      lines.push(`${i + 1}. ${t}${meta ? ` (${meta})` : ''} — ${load}`);
    });
    return lines.join('\n');
  };

  const handleExportImage = async (share: boolean) => {
    setIsExporting(true);
    try {
      const canvas = await createTimetableCanvas('roster', data, {
        teacherPeriodSummary,
        teacherTotalPeriods: getTeacherTotalPeriods,
        getLeavesForDate,
        docHtml: buildRosterDoc(data, getTeacherTotalPeriods, 'png')
      });
      const fileName = `TimetableGrid-Roster-${stamp}.png`;
      if (share) {
        await shareCanvasPng({
          canvas,
          fileName,
          title: 'Teachers Roster',
          fallbackText: buildPlainText()
        });
      } else {
        await saveCanvasPng(canvas, fileName);
      }
    } catch (err) {
      console.error('Roster image export failed:', err);
      toast.error('Could not export Teachers Roster image.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#1A1C19] rounded-2xl p-4 sm:p-5 border border-[#E2DFD7] dark:border-[#2D302A]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight">
              Teachers Roster
            </h2>
            <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 tabular-nums">
              {data.teachers.length} staff members · groups, grades, incharge roles &amp; workload
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[44px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>Print Roster</span>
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
              aria-label="Share roster"
              className="min-h-[44px] min-w-[44px] px-3 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2C3029] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Share2 className="w-4 h-4" />
              <span className="hidden sm:inline">Share</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Compact Rows (unboxed metadata, no pill badges) */}
      <div className="sm:hidden bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] divide-y divide-[#EFECE5] dark:divide-[#242722]">
        {data.teachers.map(t => {
          const info = data.teacherInfo[t] || { qual: '', rank: '', desig: '' };
          const incharge = data.classes.filter(c => c[1] === t).map(c => c[0]).join(', ');
          const total = getTeacherTotalPeriods(t);
          const meta = [info.qual, info.rank, info.desig].filter(Boolean).join(' · ');
          return (
            <div key={t} className="px-4 py-3 flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">{t}</div>
                {meta && (
                  <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] mt-0.5 truncate">{meta}</div>
                )}
                {incharge && (
                  <div className="text-xs text-[#1B4D3E] dark:text-[#6BB68E] font-medium mt-0.5">
                    Incharge: {incharge}
                  </div>
                )}
              </div>
              <div className="shrink-0 text-right">
                <div className="font-mono font-bold text-sm text-[#1B4D3E] dark:text-[#6BB68E] tabular-nums">
                  {formatPeriodsDW(total, data.daysPerWeek, data.periodsDisplay)}
                </div>
                <div className="text-[10px] text-[#7C7A72] dark:text-[#82817A] uppercase tracking-wider">
                  {periodsHeading(data.periodsDisplay).replace('Periods', '').replace(/^[ /]/, '')}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Tablet / Desktop Table */}
      <div className="hidden sm:block bg-white dark:bg-[#1A1C19] rounded-2xl border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse [&_th]:whitespace-nowrap">
            <thead className="bg-[#EFECE5] dark:bg-[#222520] border-b border-[#E2DFD7] dark:border-[#2D302A]">
              <tr>
                <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D]">Teacher</th>
                <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D]">Group</th>
                <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D]">Grade</th>
                <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D]">Designation</th>
                <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D]">Incharge Of</th>
                <th className="py-3 px-4 font-bold text-[#5C5B55] dark:text-[#A6A59D] text-right">
                  {periodsHeading(data.periodsDisplay)}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE5] dark:divide-[#242722]">
              {data.teachers.map(t => {
                const info = data.teacherInfo[t] || { qual: '', rank: '', desig: '' };
                const incharge = data.classes.filter(c => c[1] === t).map(c => c[0]).join(', ');
                const total = getTeacherTotalPeriods(t);

                return (
                  <tr key={t} className="hover:bg-[#F6F5F1]/60 dark:hover:bg-[#222520]/40">
                    <td className="py-3 px-4 font-semibold text-[#1C1D1A] dark:text-[#ECEBE6] text-sm">{t}</td>
                    <td className="py-3 px-4 text-[#5C5B55] dark:text-[#A6A59D]">{info.qual || '—'}</td>
                    <td className="py-3 px-4 text-[#5C5B55] dark:text-[#A6A59D]">{info.rank || '—'}</td>
                    <td className="py-3 px-4 text-[#5C5B55] dark:text-[#A6A59D]">{info.desig || '—'}</td>
                    <td className="py-3 px-4 font-medium text-[#1C1D1A] dark:text-[#ECEBE6]">{incharge || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-[#1B4D3E] dark:text-[#6BB68E] tabular-nums">
                      {formatPeriodsDW(total, data.daysPerWeek, data.periodsDisplay)}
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
