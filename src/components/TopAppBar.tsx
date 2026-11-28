import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Undo2, Redo2, Moon, Sun, HelpCircle, Download, Share, X, History, Check } from 'lucide-react';
import { useTimetable } from '../context/TimetableContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useBackClose } from '../hooks/useBackClose';
import { ChangeHistoryModal } from './ChangeHistoryModal';

interface TopAppBarProps {
  onOpenHelp: () => void;
  activeViewTitle: string;
}

export const TopAppBar: React.FC<TopAppBarProps> = ({ onOpenHelp, activeViewTitle }) => {
  const { canUndo, canRedo, undo, redo, savedFlash, darkMode, toggleDarkMode, changeLog } = useTimetable();
  const [showHistory, setShowHistory] = useState(false);
  const undoCount = changeLog.undo.length;
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showInstallModal, setShowInstallModal] = useState<null | 'ios' | 'other'>(null);
  useBackClose(!!showInstallModal, () => setShowInstallModal(null));

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowInstallModal('ios');
      return;
    }
    if (isInstallable) {
      const ok = await install();
      if (!ok) {
        setShowInstallModal('other');
      }
      return;
    }
    setShowInstallModal('other');
  };

  const showInstallButton = !isInstalled;

  return (
    <>
      <header className="sticky top-0 z-40">
        <div
          aria-hidden="true"
          className="w-full bg-[#1B4D3E]"
          style={{ height: 'var(--safe-area-inset-top, env(safe-area-inset-top, 0px))' }}
        />
        <div className="bg-[#F6F5F1]/92 dark:bg-[#111210]/92 backdrop-blur-md border-b border-[#E2DFD7] dark:border-[#2D302A] transition-colors">
          <div className="h-[52px] max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2">
          {/* Left: Brand on mobile, Page Title on desktop */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden w-8 h-8 rounded-lg bg-[#1B4D3E] dark:bg-[#4E9670] flex items-center justify-center text-white dark:text-[#0B1610] font-extrabold text-xs tracking-tight shrink-0">
              TG
            </div>
            <div className="min-w-0 flex items-baseline gap-2">
              <h1 className="text-[15px] sm:text-base font-bold tracking-tight text-[#1C1D1A] dark:text-[#ECEBE6] truncate">
                <span className="lg:hidden">{activeViewTitle}</span>
                <span className="hidden lg:inline">{activeViewTitle}</span>
              </h1>
              {savedFlash && (
                <span
                  role="status"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4D3E] dark:text-[#6BB68E] shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Saved</span>
                </span>
              )}
            </div>
          </div>

          {/* Right: Compact, 44x44 ergonomic controls */}
          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            {/* Undo/Redo on tablet & desktop */}
            <div className="hidden sm:flex items-center mr-1">
              <button
                type="button"
                onClick={undo}
                disabled={!canUndo}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-30 disabled:pointer-events-none rounded-xl transition-colors"
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Undo2 className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={!canRedo}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6] hover:bg-[#EFECE5] dark:hover:bg-[#222520] disabled:opacity-30 disabled:pointer-events-none rounded-xl transition-colors"
                title="Redo (Ctrl+Y)"
                aria-label="Redo"
              >
                <Redo2 className="w-[18px] h-[18px]" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowHistory(true)}
              className="min-h-[44px] min-w-[44px] px-2 flex items-center justify-center gap-1.5 text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6] hover:bg-[#EFECE5] dark:hover:bg-[#222520] rounded-xl transition-colors"
              title="Recent changes"
              aria-label={`Recent changes${undoCount > 0 ? ` (${undoCount})` : ''}`}
            >
              <History className="w-[18px] h-[18px]" />
              {undoCount > 0 && (
                <span className="text-[11px] font-bold tabular-nums text-[#1B4D3E] dark:text-[#6BB68E]">
                  {undoCount > 99 ? '99+' : undoCount}
                </span>
              )}
            </button>

            {showInstallButton && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="min-h-[44px] min-w-[44px] sm:px-3 flex items-center justify-center gap-1.5 text-[#1B4D3E] dark:text-[#6BB68E] hover:bg-[#E6F0EC] dark:hover:bg-[#192C23] rounded-xl text-xs font-semibold transition-colors"
                title="Install TimetableGrid as an app"
                aria-label="Install app"
              >
                <Download className="w-[18px] h-[18px]" />
                <span className="hidden sm:inline">Install</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleDarkMode}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6] hover:bg-[#EFECE5] dark:hover:bg-[#222520] rounded-xl transition-colors"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="w-[18px] h-[18px] text-amber-400" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            <button
              type="button"
              onClick={onOpenHelp}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6] hover:bg-[#EFECE5] dark:hover:bg-[#222520] rounded-xl transition-colors"
              title="User Guide & Help"
              aria-label="Help"
            >
              <HelpCircle className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
        </div>
      </header>

      <ChangeHistoryModal isOpen={showHistory} onClose={() => setShowHistory(false)} />

      {typeof document !== 'undefined' && showInstallModal &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setShowInstallModal(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Install TimetableGrid"
              className="w-full max-w-full sm:max-w-sm max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#1A1C19] rounded-t-2xl sm:rounded-2xl p-6 pb-safe shadow-2xl border-t sm:border border-[#E2DFD7] dark:border-[#2D302A]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5">
                  <Download className="w-5 h-5 text-[#1B4D3E] dark:text-[#6BB68E] shrink-0" />
                  <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
                    Install TimetableGrid
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInstallModal(null)}
                  className="min-h-[44px] min-w-[44px] -mr-2.5 -mt-2.5 flex items-center justify-center text-[#5C5B55] hover:text-[#1C1D1A] dark:text-[#A6A59D] dark:hover:text-[#ECEBE6] rounded-xl"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {showInstallModal === 'ios' && (
                <>
                  <p className="text-sm text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed mb-4">
                    On iPhone and iPad, install from <strong className="text-[#1C1D1A] dark:text-[#ECEBE6]">Safari</strong>:
                  </p>
                  <ol className="text-sm text-[#1C1D1A] dark:text-[#ECEBE6] leading-relaxed space-y-2 mb-4 list-decimal pl-5">
                    <li>
                      Tap the <strong>Share</strong> button
                      <span className="inline-flex items-center justify-center align-middle mx-1 px-1.5 py-0.5 bg-[#EFECE5] dark:bg-[#222520] rounded">
                        <Share className="w-3.5 h-3.5" />
                      </span>
                      in Safari&apos;s toolbar.
                    </li>
                    <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                    <li>Tap <strong>Add</strong> in the top-right corner.</li>
                  </ol>
                  <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] pt-3 border-t border-[#E2DFD7] dark:border-[#2D302A]">
                    Tip: If you opened this page in Chrome on iOS, copy the address and open it in Safari first.
                  </p>
                </>
              )}

              {showInstallModal === 'other' && (
                <>
                  <p className="text-sm text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed mb-4">
                    Your browser doesn&apos;t show an automatic install prompt. You can install manually:
                  </p>
                  <ul className="text-sm text-[#1C1D1A] dark:text-[#ECEBE6] leading-relaxed space-y-2 mb-4 list-disc pl-5">
                    <li>
                      <strong>Android:</strong> Open in Chrome → tap ⋮ → <strong>Install app</strong>
                    </li>
                    <li>
                      <strong>iPhone / iPad:</strong> Open in Safari → Share → <strong>Add to Home Screen</strong>
                    </li>
                    <li>
                      <strong>Desktop:</strong> Open in Chrome or Edge → click the install icon in the address bar
                    </li>
                  </ul>
                  <p className="text-xs text-[#5C5B55] dark:text-[#A6A59D] pt-3 border-t border-[#E2DFD7] dark:border-[#2D302A]">
                    Once installed, TimetableGrid runs completely offline from your home screen.
                  </p>
                </>
              )}

              <button
                type="button"
                onClick={() => setShowInstallModal(null)}
                className="w-full mt-5 min-h-[44px] bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] font-semibold text-sm rounded-xl transition-colors"
              >
                Got it
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};