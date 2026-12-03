import { AWARD_LABEL, awardHeading, awardText, championRule, fmt, missRule } from '@repo/domain';
import type { AwardState } from '@repo/types';

import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { AwardIcon, Icon } from '@/design/icons';
import { Meter } from '@/design/meter';

/**
 * Monthly award card (award.js:18-35) with D3: Perfect Attendant = no late arrivals (trophy),
 * Time Champion = 1..L allowed late arrivals (medal). No preview cycling.
 */
export function AwardCard({
  award: s,
  today,
}: {
  award: AwardState;
  today: string;
}): React.JSX.Element {
  const L = s.limit;
  const won = s.award !== 'NONE';
  const tile = (
    name: 'PERFECT_ATTENDANT' | 'TIME_CHAMPION',
    rule: string,
    // The prototype's icon names: its "Time Champion" path is the trophy.
    icon: 'Time Champion' | 'Perfect Attendant',
  ) => {
    const mine = s.award === name;
    const st = mine ? (
      <Chip kind="ok">{s.left ? 'On track' : 'Won'}</Chip>
    ) : name === 'TIME_CHAMPION' && s.award === 'PERFECT_ATTENDANT' ? null : (
      <Chip kind="neutral">Missed</Chip>
    );

    return (
      <li className={mine ? 'on' : ''}>
        <span className="awi">
          <AwardIcon name={icon} />
        </span>
        <span>
          <b>{AWARD_LABEL[name]}</b>
          <small>{rule}</small>
        </span>
        {st}
      </li>
    );
  };

  return (
    <Card
      title={`${fmt(today, { month: 'long' })} attendance award`}
      className="awcard"
      right={
        <span className="chip">
          Last month:{' '}
          {s.lastMonth && s.lastMonth !== 'NONE' ? AWARD_LABEL[s.lastMonth] : 'No award'}
        </span>
      }
    >
      <div className="body award">
        <div className="aw-main">
          <h3>{awardHeading(s)}</h3>
          <p>{awardText(s, L, { onTimeBy: s.onTimeBy, latestBy: s.latestBy })}</p>
          {won ? (
            <Meter
              parts={[['c-blue', s.done, 'Days attended']]}
              total={s.done + s.left}
              label={`${String(s.done)} of ${String(s.done + s.left)} working days completed`}
            />
          ) : null}
        </div>
        <ul className="aw-list">
          {won ? (
            <>
              {tile('PERFECT_ATTENDANT', 'No late arrivals', 'Time Champion')}
              {tile('TIME_CHAMPION', championRule(L), 'Perfect Attendant')}
            </>
          ) : (
            <li className="on miss">
              <span className="awi">
                <Icon name="error" size={22} />
              </span>
              <span>
                <b>No award</b>
                <small>{missRule(L)}</small>
              </span>
              <Chip kind="bad">This month</Chip>
            </li>
          )}
        </ul>
      </div>
    </Card>
  );
}
