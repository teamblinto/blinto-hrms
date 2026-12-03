/** `tip(value, label)` (charts.js:39): the attributes the global tooltip reads. */
export const tip = (value: string | number, label: string): Record<string, string> => ({
  'data-tip': String(value),
  'data-tipl': label,
});
