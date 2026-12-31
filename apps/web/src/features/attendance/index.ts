/** Public surface of the attendance feature (SPEC §8.2 rule 3). */
export { useAttendanceMonth, useTodayStatus, useWorkforce, useWorkforceClock } from './api';
export { ClockCard } from './clock-card';
export { AttendanceHistoryCard, MonthOverview } from './history-card';
export { inText, outText, workedText } from './format';
export { WarningNotice } from './my-warnings';
export { DayResultChip, lateCells, MonthPicks } from './parts';
