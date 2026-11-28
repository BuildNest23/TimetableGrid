import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  LayoutDashboard,
  CalendarClock,
  TableProperties,
  UserCheck,
  UserCircle,
  Menu,
  Settings,
  BookOpen,
  Printer,
  X,
  Undo2,
  Redo2
} from 'lucide-react';
import { ActiveTab } from '../types/timetable';
import { useBackClose } from '../hooks/useBackClose';
import { useTimetable } from '../context/TimetableContext';

interface BottomNavBarProps {
  currentTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({ currentTab, onSelectTab }) => {
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const { data, canUndo, canRedo, undo, redo } = useTimetable();
  useBackClose(showMoreSheet, () => setShowMoreSheet(false));

  const mainTabs = [
    { id: 'dashboard' as ActiveTab, label: 'Home', desktopLabel: 'Dashboard', icon: LayoutDashboard },
    { id: 'editor' as ActiveTab, label: 'Editor', desktopLabel: 'Timetable Editor', icon: CalendarClock },
    { id: 'views' as ActiveTab, label: 'Views', desktopLabel: 'View Timetables', icon: TableProperties },
    { id: 'substitute' as ActiveTab, label: 'Staff', desktopLabel: 'Substitute & Staff', icon: UserCheck },
  ];

  const moreTabs = [
    { id: 'my' as ActiveTab, label: 'My Schedule', icon: UserCircle, desc: 'Your personal classes & Android period alerts' },
    { id: 'printstudio' as ActiveTab, label: 'Print Studio', icon: Printer, desc: 'A4 preview, font scaling & multi-page layouts' },
    { id: 'master' as ActiveTab, label: 'Master Data', icon: BookOpen, desc: 'Teachers, subjects & class rosters' },
    { id: 'settings' as ActiveTab, label: 'School Setup', icon: Settings, desc: 'Periods, timings, backup & validation' },
  ];

  const isMoreActive = moreTabs.some(t => t.id === currentTab);
  const isTabActive = (id: ActiveTab) =>
    id === 'substitute' ? ['substitute', 'freestaff', 'roster'].includes(currentTab) : currentTab === id;

  return (
    <>
      {/* Desktop Persistent Left Sidebar (248px) */}
      <aside
        aria-label="Primary navigation"
        className="hidden lg:flex fixed inset-y-0 left-0 z-40 w-[248px] flex-col bg-white dark:bg-[#1A1C19] border-r border-[#E2DFD7] dark:border-[#2D302A] transition-colors"
      >
        {/* Brand Block */}
        <div className="px-5 h-[52px] flex items-center gap-3 border-b border-[#E2DFD7] dark:border-[#2D302A] shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#1B4D3E] dark:bg-[#4E9670] flex items-center justify-center text-white dark:text-[#0B1610] font-extrabold text-xs tracking-tight shrink-0">
            TG
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#1C1D1A] dark:text-[#ECEBE6] tracking-tight truncate">
              TimetableGrid
            </div>
            <div className="text-[11px] text-[#7C7A72] dark:text-[#82817A] truncate">
              {data.schoolName || 'School Timetable'}
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div>
            <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7C7A72] dark:text-[#82817A]">
              Workspace
            </div>
            <div className="space-y-1">
              {mainTabs.map(tab => {
                const Icon = tab.icon;
                const isActive = isTabActive(tab.id);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectTab(tab.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full min-h-[44px] px-3 flex items-center gap-3 rounded-xl text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610]'
                        : 'text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="truncate">{tab.desktopLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7C7A72] dark:text-[#82817A]">
              Personal &amp; Admin
            </div>
            <div className="space-y-1">
              {moreTabs.map(tab => {
                const Icon = tab.icon;
                const isActive = isTabActive(tab.id);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectTab(tab.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full min-h-[44px] px-3 flex items-center gap-3 rounded-xl text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#1B4D3E] dark:bg-[#4E9670] text-white dark:text-[#0B1610]'
                        : 'text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        {/* Sidebar Footer: Compact offline metadata & Undo/Redo */}
        <div className="p-3 border-t border-[#E2DFD7] dark:border-[#2D302A] space-y-2 shrink-0">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              className="min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] disabled:opacity-35 disabled:pointer-events-none transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              className="min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] text-xs font-semibold text-[#5C5B55] dark:text-[#A6A59D] hover:bg-[#F6F5F1] dark:hover:bg-[#222520] disabled:opacity-35 disabled:pointer-events-none transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span>Redo</span>
            </button>
          </div>
          <div className="px-1 text-[11px] text-[#7C7A72] dark:text-[#82817A] tabular-nums flex items-center justify-between">
            <span>{data.classes.length} classes · {data.teachers.length} staff</span>
            <span>Offline</span>
          </div>
        </div>
      </aside>

      {/* Mobile & Tablet Fixed Bottom Bar (56px + safe area) */}
      <nav
        id="bottomNavBar"
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#1A1C19]/95 backdrop-blur-md border-t border-[#E2DFD7] dark:border-[#2D302A] pb-safe transition-colors"
      >
        <div className="grid grid-cols-5 h-[56px] items-stretch">
          {mainTabs.map(tab => {
            const Icon = tab.icon;
            const isActive = isTabActive(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center min-h-[44px] gap-0.5 transition-colors ${
                  isActive
                    ? 'text-[#1B4D3E] dark:text-[#6BB68E] font-bold'
                    : 'text-[#7C7A72] dark:text-[#82817A] font-medium hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
                }`}
              >
                {isActive && (
                  <span className="absolute top-0 inset-x-4 h-[2px] bg-[#1B4D3E] dark:bg-[#4E9670] rounded-b-full" />
                )}
                <Icon className="w-[20px] h-[20px]" />
                <span className="text-[11px] leading-none tracking-tight">{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setShowMoreSheet(true)}
            aria-expanded={showMoreSheet}
            className={`relative flex flex-col items-center justify-center min-h-[44px] gap-0.5 transition-colors ${
              isMoreActive
                ? 'text-[#1B4D3E] dark:text-[#6BB68E] font-bold'
                : 'text-[#7C7A72] dark:text-[#82817A] font-medium hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
            }`}
          >
            {isMoreActive && (
              <span className="absolute top-0 inset-x-4 h-[2px] bg-[#1B4D3E] dark:bg-[#4E9670] rounded-b-full" />
            )}
            <Menu className="w-[20px] h-[20px]" />
            <span className="text-[11px] leading-none tracking-tight">More</span>
          </button>
        </div>
      </nav>

      {/* Portaled Mobile "More" Drawer */}
      {typeof document !== 'undefined' && showMoreSheet &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-end bg-black/50 backdrop-blur-[2px]"
            onClick={() => setShowMoreSheet(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="More sections"
              className="w-full max-w-full max-h-[90dvh] flex flex-col bg-white dark:bg-[#1A1C19] rounded-t-2xl border-t border-[#E2DFD7] dark:border-[#2D302A] pb-safe shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="pt-2.5 pb-1 flex justify-center">
                <div className="w-10 h-1 bg-[#D6D3CB] dark:bg-[#3A3E36] rounded-full" />
              </div>

              <div className="flex items-center justify-between px-5 py-2.5 border-b border-[#E2DFD7] dark:border-[#2D302A]">
                <h3 className="text-base font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
                  More
                </h3>
                <button
                  type="button"
                  onClick={() => setShowMoreSheet(false)}
                  aria-label="Close menu"
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6] rounded-xl"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3 space-y-1 flex-1 max-h-[65dvh] overflow-y-auto">
                {moreTabs.map(tab => {
                  const Icon = tab.icon;
                  const isActive = currentTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        onSelectTab(tab.id);
                        setShowMoreSheet(false);
                      }}
                      className={`w-full min-h-[56px] px-3.5 py-3 flex items-center gap-3.5 text-left rounded-xl transition-colors ${
                        isActive
                          ? 'bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E]'
                          : 'text-[#1C1D1A] dark:text-[#ECEBE6] hover:bg-[#F6F5F1] dark:hover:bg-[#222520]'
                      }`}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold truncate">{tab.label}</div>
                        <div className="text-xs text-[#5C5B55] dark:text-[#A6A59D] truncate">{tab.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
