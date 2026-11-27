import type { PeriodsDisplay } from '../types/timetable';

// Heading for the periods column, based on the School Setup choice.
export const periodsHeading = (mode: PeriodsDisplay = 'day'): string =>
  mode === 'day'
    ? 'Periods/Day'
    : mode === 'week'
      ? 'Periods/Week'
      : mode === 'month'
        ? 'Periods/Month'
        : 'Periods Day/Week';

export const periodsModeLabel = (mode: PeriodsDisplay = 'day'): string =>
  mode === 'day'
    ? 'Per Day'
    : mode === 'week'
      ? 'Per Week'
      : mode === 'month'
        ? 'Per Month'
        : 'Day/Week';

// Value for the periods column: per day, per week, per month (4 weeks), or "perDay/perWeek".
export const formatPeriodsDW = (
  weekTotal: number,
  daysPerWeek: number,
  mode: PeriodsDisplay = 'day'
): string => {
  const days = Math.max(1, daysPerWeek || 1);
  const perDay = Math.round((weekTotal / days) * 10) / 10;
  if (mode === 'day') return String(perDay);
  if (mode === 'week') return String(weekTotal);
  if (mode === 'month') return String(Math.round(weekTotal * 4 * 10) / 10);
  return `${perDay}/${weekTotal}`;
};

// Compact inline label for pickers and badges (e.g. "5/day", "25/wk", "100/mo").
export const formatPeriodsCompact = (
  weekTotal: number,
  daysPerWeek: number,
  mode: PeriodsDisplay = 'day'
): string => {
  const value = formatPeriodsDW(weekTotal, daysPerWeek, mode);
  if (mode === 'day') return `${value}/day`;
  if (mode === 'week') return `${value}/wk`;
  if (mode === 'month') return `${value}/mo`;
  return value;
};
