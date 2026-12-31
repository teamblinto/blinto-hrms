import { hm, lateAllowanceText, shiftText } from '@repo/domain';
import type { AttendanceMonth } from '@repo/types';
import { useState } from 'react';

import { Kpi } from '@/design/kpi';
import { Meter } from '@/design/meter';
import { PageHead } from '@/design/page-head';
import { useToday } from '@/lib/clock';

import { useAttendanceMonth, useTodayStatus } from './api';
import { AwardCard } from './award-card';
import { AttendanceHistoryCard } from './history-card';
import { clampMonth } from './format';
import { OpenWarnings, PastWarnings } from './my-warnings';

/** `myMonthKpis` (attendance.js:33-36): always this month. */
function MyKpis({ data }: { data: AttendanceMonth }): React.JSX.Element {
  const k = data.kpis;
  const n = k.daysWithClockIn;

  return (
    <div className="kpis">
      <Kpi
        label="On time this month"
        value={n ? `${String(Math.round((k.onTimeDays / n) * 100))}%` : 'No data'}
      >
        {n ? (
          <Meter parts={[['c-blue', k.onTimeDays, 'On time']]} total={n} label="On time days" />
        ) : null}
      </Kpi>
      <Kpi label="Average full day" value={hm(k.avgFullDayMinutes)} />
      <Kpi label="Late allowances" value={lateAllowanceText(k.lateCount, k.limit)} />
      {k.correctionsWaiting === null ? null : (
        <Kpi label="Corrections waiting" value={k.correctionsWaiting} />
      )}
    </div>
  );
}

/** My Attendance (attendance.js:128-130): header, KPIs, award card, history. */
export default function MyAttendancePage(): React.JSX.Element {
  const today = useToday();
  const { data: t } = useTodayStatus();
  const { data: current } = useAttendanceMonth('me');
  const [pick, setPick] = useState<{ y: number; m: number } | null>(null);
  const month = current ? clampMonth(pick, current) : '';
  const { data: shown } = useAttendanceMonth('me', month, month !== '' && month !== current?.month);
  const history = month === current?.month ? current : shown;

  return (
    <>
      <PageHead title="My Attendance" sub={t ? shiftText(t.officeTime) : ' '} />
      <OpenWarnings />
      {current ? <MyKpis data={current} /> : null}
      <div className="grid">
        {current?.award ? <AwardCard award={current.award} today={today} /> : null}
        {history ? <AttendanceHistoryCard data={history} onMonthChange={setPick} /> : null}
      </div>
      <PastWarnings />
    </>
  );
}
