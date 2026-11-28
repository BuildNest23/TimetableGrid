import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
}

interface ToastContextType {
  show: (message: string, tone?: ToastTone, durationMs?: number, action?: ToastAction) => void;
  success: (message: string, durationMs?: number, action?: ToastAction) => void;
  error: (message: string, durationMs?: number) => void;
  info: (message: string, durationMs?: number, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const show = useCallback((message: string, tone: ToastTone = 'info', durationMs = 3400, action?: ToastAction) => {
    const id = nextId.current++;
    setToasts(prev => [...prev.slice(-2), { id, message, tone, action }]);
    window.setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, durationMs);
  }, []);

  const success = useCallback((message: string, durationMs?: number, action?: ToastAction) => {
    show(message, 'success', durationMs, action);
  }, [show]);

  const error = useCallback((message: string, durationMs = 4600) => {
    show(message, 'error', durationMs);
  }, [show]);

  const info = useCallback((message: string, durationMs?: number, action?: ToastAction) => {
    show(message, 'info', durationMs, action);
  }, [show]);

  return (
    <ToastContext.Provider value={{ show, success, error, info }}>
      {children}
      {typeof document !== 'undefined' && toasts.length > 0 &&
        createPortal(
          <div
            aria-live="polite"
            className="fixed bottom-[76px] lg:bottom-5 left-1/2 -translate-x-1/2 lg:left-auto lg:translate-x-0 lg:right-6 z-[120] flex flex-col gap-2 w-[calc(100%-24px)] max-w-md pointer-events-none"
          >
            {toasts.map(item => {
              const Icon = item.tone === 'success' ? CheckCircle2 : item.tone === 'error' ? AlertCircle : Info;
              const toneCls =
                item.tone === 'error'
                  ? 'bg-[#7F1D1D] text-white border-[#991B1B]'
                  : item.tone === 'success'
                    ? 'bg-[#1B4D3E] text-white border-[#276653]'
                    : 'bg-[#1C1D1A] text-[#F6F5F1] border-[#343631] dark:bg-[#242722] dark:border-[#3A3E36]';
              return (
                <div
                  key={item.id}
                  role="status"
                  className={`pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-lg text-sm font-medium ${toneCls}`}
                >
                  <Icon className="w-4 h-4 shrink-0 opacity-90" />
                  <span className="flex-1 leading-snug break-words min-w-0">{item.message}</span>
                  {item.action && (
                    <button
                      type="button"
                      onClick={() => {
                        const fn = item.action?.onClick;
                        dismiss(item.id);
                        fn?.();
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-white/20 hover:bg-white/30 active:bg-white/35 text-white text-xs font-semibold transition-colors shrink-0 cursor-pointer"
                    >
                      {item.action.label}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => dismiss(item.id)}
                    aria-label="Dismiss notification"
                    className="min-h-[36px] min-w-[36px] -mr-1.5 flex items-center justify-center rounded-lg hover:bg-white/15 transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextType => {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
};
