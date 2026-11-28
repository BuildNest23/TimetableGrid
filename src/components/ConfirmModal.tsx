import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, HelpCircle, CheckCircle, Info } from 'lucide-react';
import { useBackClose } from '../hooks/useBackClose';

export interface ConfirmDialogOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  type?: 'confirm' | 'prompt';
  defaultValue?: string;
  icon?: 'warning' | 'info' | 'success' | 'question';
}

interface ConfirmModalProps {
  isOpen: boolean;
  options: ConfirmDialogOptions;
  onConfirm: (val?: string) => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  options,
  onConfirm,
  onCancel
}) => {
  const [inputValue, setInputValue] = useState(options.defaultValue || '');
  const inputRef = useRef<HTMLInputElement>(null);
  useBackClose(isOpen, onCancel);

  useEffect(() => {
    if (isOpen) {
      setInputValue(options.defaultValue || '');
      if (options.type === 'prompt') {
        window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 120);
      }
    }
  }, [isOpen, options.defaultValue, options.type]);

  if (!isOpen || typeof document === 'undefined') return null;

  const renderIcon = () => {
    if (options.danger || options.icon === 'warning') {
      return <AlertTriangle className="w-6 h-6 text-[#991B1B] dark:text-[#F87171]" />;
    }
    if (options.icon === 'success') {
      return <CheckCircle className="w-6 h-6 text-[#1B4D3E] dark:text-[#6BB68E]" />;
    }
    if (options.icon === 'question') {
      return <HelpCircle className="w-6 h-6 text-[#92400E] dark:text-[#FBBF24]" />;
    }
    return <Info className="w-6 h-6 text-[#1B4D3E] dark:text-[#6BB68E]" />;
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center sm:p-4 bg-black/50 backdrop-blur-[2px]"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={options.title || 'Confirm Action'}
        className="w-full max-w-full sm:max-w-sm max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#1A1C19] rounded-t-2xl sm:rounded-2xl p-6 pb-safe shadow-2xl border-t sm:border border-[#E2DFD7] dark:border-[#2D302A]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 mb-3">
          <div className="shrink-0 mt-0.5">{renderIcon()}</div>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              {options.title || 'Confirm Action'}
            </h3>
            <p className="text-sm text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed mt-1 whitespace-pre-line">
              {options.message}
            </p>
          </div>
        </div>

        {options.type === 'prompt' && (
          <div className="mt-4 mb-5">
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#F6F5F1] dark:bg-[#111210] border border-[#E2DFD7] dark:border-[#2D302A] rounded-xl text-sm text-[#1C1D1A] dark:text-[#ECEBE6] focus:outline-hidden focus:ring-2 focus:ring-[#1B4D3E] dark:focus:ring-[#4E9670]"
              placeholder="Enter value..."
              onKeyDown={(e) => {
                if (e.key === 'Enter') onConfirm(inputValue);
                if (e.key === 'Escape') onCancel();
              }}
            />
          </div>
        )}

        <div className="flex gap-2.5 mt-5">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 min-h-[44px] px-4 bg-[#F6F5F1] hover:bg-[#EFECE5] dark:bg-[#222520] dark:hover:bg-[#2C3029] border border-[#E2DFD7] dark:border-[#2D302A] text-[#1C1D1A] dark:text-[#ECEBE6] font-semibold text-sm rounded-xl transition-colors"
          >
            {options.cancelText || 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(options.type === 'prompt' ? inputValue : undefined)}
            className={`flex-1 min-h-[44px] px-4 font-semibold text-sm rounded-xl transition-colors ${
              options.danger
                ? 'bg-[#991B1B] hover:bg-[#7F1D1D] text-white'
                : 'bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610]'
            }`}
          >
            {options.confirmText || 'Confirm'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
