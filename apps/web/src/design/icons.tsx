import { AWARD_ICON, type IconName, ICONS } from './icon-paths';

export type { IconName };

/** `ic(name, size)` (ui.js:3): a Tasky icon, decorative. */
export function Icon({ name, size = 18 }: { name: IconName; size?: number }): React.JSX.Element {
  return (
    <svg
      className="ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}

export type AwardName = keyof typeof AWARD_ICON;

/** Trophy (Time Champion) or medal (Perfect Attendant), award.js:3-6. */
export function AwardIcon({ name }: { name: AwardName }): React.JSX.Element {
  return (
    <svg viewBox="0 0 256 256" aria-hidden="true">
      <path d={AWARD_ICON[name]} />
    </svg>
  );
}
