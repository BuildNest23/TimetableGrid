import React from 'react';
import { createPortal } from 'react-dom';
import { useBackClose } from '../hooks/useBackClose';
import { X, BookOpen, Layers, CheckCircle2, FileSpreadsheet, Printer, Smartphone } from 'lucide-react';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose }) => {
  useBackClose(isOpen, onClose);
  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center sm:p-5 bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="TimetableGrid Guide"
        className="w-full max-w-full sm:max-w-2xl max-h-[90dvh] flex flex-col bg-white dark:bg-[#1A1C19] rounded-t-2xl sm:rounded-2xl shadow-2xl border-t sm:border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
            <div>
              <h2 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
                TimetableGrid Guide
              </h2>
              <p className="text-xs text-[#7C7A72] dark:text-[#82817A]">Offline School Scheduling Manual</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#5C5B55] hover:text-[#1C1D1A] dark:text-[#A6A59D] dark:hover:text-[#ECEBE6] rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6 text-sm text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed">
          <section>
            <h3 className="text-xs font-bold text-[#1B4D3E] dark:text-[#6BB68E] uppercase tracking-[0.06em] mb-2.5 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> 1. Quick Start Workflow
            </h3>
            <ol className="list-decimal pl-5 space-y-1.5 text-sm text-[#1C1D1A] dark:text-[#ECEBE6]">
              <li><strong>School Setup:</strong> Configure your school name, session, period count, days per week, and break timing.</li>
              <li><strong>Master Data:</strong> Add teachers (with Group/Grade/Designation), subjects, and classes.</li>
              <li><strong>Timetable Editor:</strong> Assign periods using Fast Edit or click any cell in Full Grid View for quick editing.</li>
              <li><strong>View Timetables:</strong> Inspect Whole School, Class-wise, or Teacher-wise schedules and export PNG cards.</li>
              <li><strong>Print Studio:</strong> Preview A4 landscape layouts, adjust font scale, or export multi-tab Excel workbooks.</li>
            </ol>
          </section>

          <section className="pt-5 border-t border-[#E2DFD7] dark:border-[#2D302A]">
            <h3 className="text-xs font-bold text-[#1B4D3E] dark:text-[#6BB68E] uppercase tracking-[0.06em] mb-2 flex items-center gap-2">
              <Layers className="w-4 h-4" /> 2. 2nd Subject Slots (Dual Courses)
            </h3>
            <p className="text-xs mb-2">
              When a single period divides students or rotates across days:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-sm text-[#1C1D1A] dark:text-[#ECEBE6]">
              <li><strong>Parallel:</strong> Two subjects taught simultaneously (e.g., Biology and Computer Science in separate labs).</li>
              <li><strong>Rotation:</strong> Subject 1 on standard days, Subject 2 on selected weekdays.</li>
              <li><strong>Same Teacher:</strong> One teacher handling two combined subjects without double-counting weekly load.</li>
            </ul>
          </section>

          <section className="pt-5 border-t border-[#E2DFD7] dark:border-[#2D302A]">
            <h3 className="text-xs font-bold text-[#1B4D3E] dark:text-[#6BB68E] uppercase tracking-[0.06em] mb-2 flex items-center gap-2">
              <Smartphone className="w-4 h-4" /> 3. Substitute Recommendations
            </h3>
            <p className="text-sm text-[#1C1D1A] dark:text-[#ECEBE6] leading-relaxed">
              Mark absent staff for any date to see workload-balanced recommendations, matching Group/Grade suggestions, and all available free teachers per period.
            </p>
          </section>

          <section className="pt-5 border-t border-[#E2DFD7] dark:border-[#2D302A] grid sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center gap-2 font-bold text-sm text-[#1C1D1A] dark:text-[#ECEBE6] mb-1">
                <FileSpreadsheet className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" /> Excel (.xlsx) Export
              </div>
              <p className="text-xs">
                Generates a multi-sheet Excel workbook with Whole School, All Teachers, Class cards, and Timings fully offline.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 font-bold text-sm text-[#1C1D1A] dark:text-[#ECEBE6] mb-1">
                <Printer className="w-4 h-4 text-[#1B4D3E] dark:text-[#6BB68E]" /> Cut-Out Teacher Grids
              </div>
              <p className="text-xs">
                Print 4×2, 3×2, or 2×2 teacher strips on A4 with clean cut-lines ready for staff distribution.
              </p>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#E2DFD7] dark:border-[#2D302A] flex justify-end pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-6 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] font-semibold text-sm rounded-xl transition-colors"
          >
            Got it
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
