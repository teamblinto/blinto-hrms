/** `key(items)` (charts.js:40): a legend of [swatch class, text]. */
export function Keys({
  items,
}: {
  items: readonly (readonly [cls: string, text: string])[];
}): React.JSX.Element {
  return (
    <ul className="keys">
      {items.map(([cls, text]) => (
        <li key={text}>
          <i className={cls} />
          {text}
        </li>
      ))}
    </ul>
  );
}
