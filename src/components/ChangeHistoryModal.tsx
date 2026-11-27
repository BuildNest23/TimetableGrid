import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Undo2, Redo2, History } from 'lucide-react';
import { useTimetable } from '../context/TimetableContext';
import { useBackClose } from '../hooks/useBackClose';
import { HistoryEntry, HISTORY_DAYS } from '../utils/changeLog';

interface ChangeHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PAGE = 10;

function formatTime(ts: number): string {
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) return time;
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}

interface Item {
  entry: HistoryEntry;
  undone: boolean;
  isNextUndo: boolean;
  isNextRedo: boolean;
}

export const ChangeHistoryModal: React.FC<ChangeHistoryModalProps> = ({ isOpen, onClose }) => {
  const { changeLog, undo, redo, clearChangeLog } = useTimetable();
  const [visible, setVisible] = useState(PAGE);
  const [confirmClear, setConfirmClear] = useState(false);

  useBackClose(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setVisible(PAGE);
      setConfirmClear(false);
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  const items: Item[] = useMemo(() => {
    const { undo: u, redo: r } = changeLog;
    const undone: Item[] = r.map((entry, i) => ({
      entry,
      undone: true,
      isNextUndo: false,
      isNextRedo: i === r.length - 1
    }));
    const active: Item[] = [...u].reverse().map((entry, i) => ({
      entry,
      undone: false,
      isNextUndo: i === 0,
      isNextRedo: false
    }));
    return [...undone, ...active];
  }, [changeLog]);

  if (!isOpen || typeof document === 'undefined') return null;

  const canUndo = changeLog.undo.length > 0;
  const canRedo = changeLog.redo.length > 0;
  const shown = items.slice(0, visible);

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center sm:justify-center bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recent changes"
        className="w-full sm:max-w-md h-[88vh] sm:h-auto sm:max-h-[85vh] flex flex-col bg-white dark:bg-[#1A1C19] rounded-t-2xl sm:rounded-2xl shadow-2xl border-t sm:border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1 bg-[#D6D3CB] dark:bg-[#3A3E36] rounded-full" />
        </div>

        <div className="flex items-start justify-between gap-3 px-5 py-3 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div>
            <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">Recent changes</h3>
            <p className="text-xs text-[#7C7A72] dark:text-[#82817A] mt-0.5 tabular-nums">
              Kept on this device for {HISTORY_DAYS} days · survives refresh
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1.5 flex items-center justify-center text-[#5C5B55] hover:text-[#1C1D1A] dark:text-[#A6A59D] dark:hover:text-[#ECEBE6] rounded-xl"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#E2DFD7] dark:divide-[#2D302A]">
          {items.length === 0 && (
            <div className="text-center py-14 px-6">
              <History className="w-8 h-8 mx-auto mb-3 text-[#7C7A72] dark:text-[#82817A]" />
              <p className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">No changes yet</p>
              <p className="text-xs text-[#7C7A72] dark:text-[#82817A] mt-1 leading-relaxed">
                Every edit you make appears here with before and after values.
              </p>
            </div>
          )}

          {shown.map(({ entry, undone, isNextUndo, isNextRedo }) => (
            <div
              key={entry.id}
              className={`px-5 py-3.5 space-y-2 ${undone ? 'opacity-65' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums min-w-0 truncate">
                  <span>{formatTime(entry.ts)}</span>
                  <span className="mx-1.5">·</span>
                  <span className="font-semibold text-[#5C5B55] dark:text-[#A6A59D]">{entry.tag}</span>
                  {undone && (
                    <>
                      <span className="mx-1.5">·</span>
                      <span className="font-bold text-[#92400E] dark:text-[#FBBF24]">Undone</span>
                    </>
                  )}
                </div>

                {isNextUndo && (
                  <button
                    type="button"
                    onClick={undo}
                    className="shrink-0 min-h-[44px] px-3.5 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] text-xs font-semibold transition-colors"
                  >
                    Undo
                  </button>
                )}
                {isNextRedo && (
                  <button
                    type="button"
                    onClick={redo}
                    className="shrink-0 min-h-[44px] px-3.5 rounded-xl bg-[#92400E] hover:bg-[#78350F] text-white text-xs font-semibold transition-colors"
                  >
                    Redo
                  </button>
                )}
                {!isNextUndo && !isNextRedo && !undone && (
                  <span className="shrink-0 text-[11px] text-[#7C7A72] dark:text-[#82817A]">
                    Undo newer first
                  </span>
                )}
              </div>

              <div className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6] break-words">
                {entry.where}
              </div>

              {entry.rows.map((r, i) => (
                <div key={i} className="space-y-1">
                  {entry.rows.length > 1 && (
                    <div className="text-xs font-medium text-[#5C5B55] dark:text-[#A6A59D] break-words">{r.label}</div>
                  )}
                  <div className="flex gap-2 items-stretch text-xs">
                    <div className="flex-1 min-w-0 rounded-lg bg-[#FDF2F2] dark:bg-[#2A1818] text-[#991B1B] dark:text-[#FCA5A5] px-2.5 py-1.5 leading-snug break-words">
                      <span className="block text-[10px] font-bold uppercase tracking-wider opacity-75">Before</span>
                      {r.before}
                    </div>
                    <div className="flex items-center text-[#7C7A72]">→</div>
                    <div className="flex-1 min-w-0 rounded-lg bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#86EFAC] px-2.5 py-1.5 leading-snug break-words">
                      <span className="block text-[10px] font-bold uppercase tracking-wider opacity-75">After</span>
                      {r.after}
                    </div>
                  </div>
                </div>
              ))}
              {entry.more > 0 && (
                <div className="text-xs text-[#7C7A72] dark:text-[#82817A] tabular-nums">
                  + {entry.more} more changes
                </div>
              )}
            </div>
          ))}

          {items.length > visible && (
            <div className="p-4">
              <button
                type="button"
                onClick={() => setVisible(v => v + PAGE)}
                className="w-full min-h-[44px] rounded-xl border border-dashed border-[#C7C3B8] dark:border-[#3A3E36] text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520]"
              >
                Show {Math.min(PAGE, items.length - visible)} more changes
              </button>
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="px-4 py-2 border-t border-[#E2DFD7] dark:border-[#2D302A]">
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="w-full min-h-[44px] text-xs font-semibold text-[#991B1B] dark:text-[#F87171] hover:underline"
              >
                Clear history
              </button>
            ) : (
              <div className="rounded-xl bg-[#FDF2F2] dark:bg-[#2A1818] border border-[#FECACA] dark:border-[#5C2323] p-3 space-y-2">
                <p className="text-xs text-[#991B1B] dark:text-[#FCA5A5] leading-relaxed">
                  Delete all {items.length} saved changes? Your timetable stays intact, but these steps can no longer be undone.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="flex-1 min-h-[44px] rounded-xl bg-white dark:bg-[#1A1C19] text-[#1C1D1A] dark:text-[#ECEBE6] text-xs font-semibold border border-[#E2DFD7] dark:border-[#2D302A]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => { clearChangeLog(); setConfirmClear(false); }}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs font-semibold"
                  >
                    Delete history
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex gap-2.5 px-4 pt-3 pb-4 pb-safe border-t border-[#E2DFD7] dark:border-[#2D302A]">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] text-sm font-semibold disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <Undo2 className="w-4 h-4" /> Undo last
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F6F5F1] dark:bg-[#222520] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] text-sm font-semibold disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <Redo2 className="w-4 h-4" /> Redo
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
