import React, { useState, useEffect } from 'react';
import { TimetableProvider, useTimetable } from './context/TimetableContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { ShareProvider } from './context/ShareContext';
import { ActiveTab } from './types/timetable';
import { useScrollRestore } from './hooks/usePersistentState';
import { initBackNav, pushTabEntry } from './utils/backStack';
import { initNativeStatusBar } from './utils/capacitorInit';
import { TopAppBar } from './components/TopAppBar';
import { BottomNavBar } from './components/BottomNavBar';
import { HelpModal } from './components/HelpModal';
import { ErrorBoundary } from './components/ErrorBoundary';

import { DashboardView } from './views/DashboardView';
import { MyScheduleView } from './views/MyScheduleView';
import { TimetableEditorView } from './views/TimetableEditorView';
import { ViewTimetablesView } from './views/ViewTimetablesView';
import { StaffHubView } from './views/StaffHubView';
import { SchoolSetupView } from './views/SchoolSetupView';
import { MasterDataView } from './views/MasterDataView';
import { PrintStudioView } from './views/PrintStudioView';
import { isAndroidPeriodAlertsAvailable, loadMyTeacherPrefs, syncPeriodAlerts } from './utils/periodAlerts';

const TAB_TITLES: Record<ActiveTab, string> = {
  dashboard: 'Dashboard',
  my: 'My Schedule',
  editor: 'Timetable Editor',
  views: 'View Timetables',
  substitute: 'Substitute Board',
  freestaff: 'Free Staff',
  roster: 'Teachers Roster',
  settings: 'School Setup',
  master: 'Master Data',
  printstudio: 'Print Studio'
};

const AppContent: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    try {
      const saved = localStorage.getItem('utCurrentTab');
      if (saved === 'printing') return 'printstudio';
      if (saved && (saved in TAB_TITLES)) return saved as ActiveTab;
    } catch { /* ignore */ }
    return 'dashboard';
  });
  // Stay at the same scroll position per tab after a refresh
  useScrollRestore(`utScroll_${activeTab}`);

  const [editorJump, setEditorJump] = useState<{ period?: number; teacher?: string; className?: string } | undefined>(undefined);
  // Set only when jumping in from the Dashboard; the Substitute board saves its own absent list per date.
  const [substituteTeacher, setSubstituteTeacher] = useState<string | undefined>(undefined);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const { data, undo, redo } = useTimetable();
  const toast = useToast();

  // Configure native Android StatusBar (solid forest green, non-overlapping)
  useEffect(() => {
    void initNativeStatusBar();
  }, []);

  // Keep Android period alerts silently synced whenever timetable, timings, or Friday schedule changes
  useEffect(() => {
    if (!isAndroidPeriodAlertsAvailable()) return;
    const prefs = loadMyTeacherPrefs();
    if (!prefs.notificationsEnabled) return;
    const timer = window.setTimeout(() => {
      void syncPeriodAlerts(data, prefs);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [data]);

  // Phone Back button: closes popups first, navigates back between views, double-back on Home to exit.
  useEffect(() => {
    return initBackNav(
      activeTab,
      (tab) => {
        if (!(tab in TAB_TITLES)) return;
        setActiveTab(tab as ActiveTab);
        try { localStorage.setItem('utCurrentTab', tab); } catch { /* ignore */ }
        window.scrollTo({ top: 0, behavior: 'auto' });
      },
      {
        onExitPrompt: () => toast.info('Press back again to exit', 2000)
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectTab = (tab: ActiveTab, jumpContext?: { period?: number; teacher?: string; className?: string }) => {
    if (tab !== activeTab) pushTabEntry(tab);
    setActiveTab(tab);
    try { localStorage.setItem('utCurrentTab', tab); } catch { /* ignore */ }
    if (jumpContext) {
      if (tab === 'substitute' && jumpContext.teacher) {
        setSubstituteTeacher(jumpContext.teacher);
      }
      setEditorJump(jumpContext);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo]);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex bg-[#F6F5F1] dark:bg-[#111210] text-[#1C1D1A] dark:text-[#ECEBE6] transition-colors duration-200">
      <BottomNavBar currentTab={activeTab} onSelectTab={handleSelectTab} />

      <div className="flex-1 flex flex-col min-w-0 max-w-full lg:pl-[248px]">
        <TopAppBar
          onOpenHelp={() => setIsHelpOpen(true)}
          activeViewTitle={TAB_TITLES[activeTab] || 'Timetable'}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-[calc(84px+env(safe-area-inset-bottom,0px))] lg:pb-12 min-w-0">
          <ErrorBoundary>
            {activeTab === 'dashboard' && <DashboardView onNavigate={handleSelectTab} />}
            {activeTab === 'my' && <MyScheduleView onNavigate={handleSelectTab} />}
            {activeTab === 'editor' && (
              <TimetableEditorView
                initialJump={editorJump}
                onJumpHandled={() => setEditorJump(undefined)}
              />
            )}
            {activeTab === 'views' && <ViewTimetablesView />}
            {(activeTab === 'substitute' || activeTab === 'freestaff' || activeTab === 'roster') && (
              <StaffHubView
                view={activeTab}
                onSelectView={handleSelectTab}
                initialTeacher={substituteTeacher}
                onTeacherHandled={() => setSubstituteTeacher(undefined)}
              />
            )}
            {activeTab === 'settings' && <SchoolSetupView onNavigate={handleSelectTab} />}
            {activeTab === 'master' && <MasterDataView />}
            {activeTab === 'printstudio' && <PrintStudioView />}
          </ErrorBoundary>
        </main>
      </div>

      <HelpModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />

      <div id="printArea" style={{ display: 'none' }} aria-hidden="true" />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <ShareProvider>
          <TimetableProvider>
            <AppContent />
          </TimetableProvider>
        </ShareProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}