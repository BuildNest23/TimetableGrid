import React from 'react';
import { ActiveTab } from '../types/timetable';
import { SubstituteView } from './SubstituteView';
import { FreeStaffView } from './FreeStaffView';
import { TeachersRosterView } from './TeachersRosterView';

type HubView = 'substitute' | 'freestaff' | 'roster';

interface StaffHubViewProps {
  view: HubView;
  onSelectView: (tab: ActiveTab) => void;
  initialTeacher?: string;
  onTeacherHandled?: () => void;
}

const SEGMENTS: { id: HubView; label: string }[] = [
  { id: 'substitute', label: 'Substitute' },
  { id: 'freestaff', label: 'Free Staff' },
  { id: 'roster', label: 'Teachers Roster' }
];

export const StaffHubView: React.FC<StaffHubViewProps> = ({
  view,
  onSelectView,
  initialTeacher,
  onTeacherHandled
}) => {
  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Staff views"
        className="grid grid-cols-3 gap-1 p-1 bg-[#EFECE5] dark:bg-[#222520] rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] sm:max-w-lg"
      >
        {SEGMENTS.map(s => {
          const active = view === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectView(s.id)}
              className={`min-h-[44px] px-2.5 rounded-lg text-xs sm:text-sm font-semibold leading-tight transition-colors ${
                active
                  ? 'bg-white dark:bg-[#1A1C19] text-[#1B4D3E] dark:text-[#6BB68E] shadow-xs'
                  : 'text-[#5C5B55] dark:text-[#A6A59D] hover:text-[#1C1D1A] dark:hover:text-[#ECEBE6]'
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      {view === 'substitute' && (
        <SubstituteView initialTeacher={initialTeacher} onTeacherHandled={onTeacherHandled} />
      )}
      {view === 'freestaff' && <FreeStaffView />}
      {view === 'roster' && <TeachersRosterView />}
    </div>
  );
};
