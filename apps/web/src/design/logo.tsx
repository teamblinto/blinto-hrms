import { GOOGLE_PATHS, LOGO_PATHS, MARK } from './logo-paths';

/** The Blinto wordmark (`LOGO`, ui.js:149). */
export function Logo(): React.JSX.Element {
  return (
    <svg viewBox="0 0 168 40" fill="#0066FF" role="img" aria-label="Blinto">
      {LOGO_PATHS.map((d) => (
        <path key={d.slice(0, 16)} d={d} />
      ))}
    </svg>
  );
}

/** The mark alone, as the top bar and clock card use it (app.js:36). */
export function Mark({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg className={className} viewBox="0 0 43 40" aria-hidden="true">
      <path d={MARK} />
    </svg>
  );
}

/** Google's "G" (`GOOGLE`, screens.js:106). */
export function GoogleMark(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      {GOOGLE_PATHS.map(([fill, d]) => (
        <path key={fill} fill={fill} d={d} />
      ))}
    </svg>
  );
}
