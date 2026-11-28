import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Check } from 'lucide-react';
import { useBackClose } from '../hooks/useBackClose';

interface MaterialBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  options: string[];
  currentValue?: string;
  onSelect: (value: string) => void;
  placeholder?: string;
  /** Optional helper text shown on the right of each option (e.g., Free / workload / already scheduled) */
  getOptionMeta?: (value: string) => { label?: string; tone?: 'free' | 'busy' | 'duplicate' | 'muted' } | null;
}

export const MaterialBottomSheet: React.FC<MaterialBottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  options,
  currentValue,
  onSelect,
  placeholder = 'Search...',
  getOptionMeta
}) => {
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  useBackClose(isOpen, onClose);

  if (!isOpen || typeof document === 'undefined') return null;

  const filtered = options.filter(opt =>
    opt.toLowerCase().includes(search.toLowerCase())
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center sm:justify-center bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-full sm:max-w-md max-h-[90dvh] sm:max-h-[82dvh] flex flex-col bg-white dark:bg-[#1A1C19] rounded-t-2xl sm:rounded-2xl shadow-2xl border-t sm:border border-[#E2DFD7] dark:border-[#2D302A] overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1 bg-[#D6D3CB] dark:bg-[#3A3E36] rounded-full" />
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#5C5B55] hover:text-[#1C1D1A] dark:text-[#A6A59D] dark:hover:text-[#ECEBE6] rounded-xl transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 py-2.5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 absolute left-3.5 text-[#7C7A72] pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={placeholder}
              className="w-full min-h-[44px] pl-10 pr-4 py-2 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-[#1C1D1A] dark:text-[#ECEBE6] placeholder:text-[#7C7A72] focus:outline-hidden focus:ring-2 focus:ring-[#1B4D3E] dark:focus:ring-[#4E9670] transition"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#EFECE5] dark:divide-[#242722] p-2">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#7C7A72]">
              No matching options found.
            </div>
          ) : (
            filtered.map((opt, i) => {
              const isSelected = opt === currentValue;
              const meta = getOptionMeta ? getOptionMeta(opt) : null;
              return (
                <button
                  key={`${opt}-${i}`}
                  type="button"
                  onClick={() => {
                    onSelect(opt);
                    onClose();
                  }}
                  className={`w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left rounded-xl transition-colors ${
                    isSelected
                      ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610] font-bold'
                      : 'text-[#1C1D1A] dark:text-[#ECEBE6] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] font-medium'
                  }`}
                >
                  <span className="truncate text-sm">{opt}</span>
                  <span className="flex items-center gap-2 shrink-0">
                    {meta?.label && (
                      <span
                        className={`text-xs tabular-nums ${
                          isSelected
                            ? 'text-white/85 dark:text-[#0B1610]/80'
                            : meta.tone === 'free'
                              ? 'text-[#1B4D3E] dark:text-[#6BB68E] font-semibold'
                              : meta.tone === 'duplicate'
                                ? 'text-[#3730A3] dark:text-[#A5B4FC] font-semibold'
                                : meta.tone === 'busy'
                                  ? 'text-[#92400E] dark:text-[#FBBF24]'
                                  : 'text-[#7C7A72] dark:text-[#82817A]'
                        }`}
                      >
                        {meta.label}
                      </span>
                    )}
                    {isSelected && <Check className="w-4 h-4 shrink-0" />}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
