/** `.oprog` (onboarding.js): a bar with "3 of 6". */
export function Progress({ done, total }: { done: number; total: number }): React.JSX.Element {
  return (
    <span className="oprog">
      <span className="bar">
        <i style={{ width: `${String(total ? (done / total) * 100 : 0)}%` }} />
      </span>
      <b>
        {done} of {total}
      </b>
    </span>
  );
}
