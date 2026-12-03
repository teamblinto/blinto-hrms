import { type ToggleGroupProps, ToggleButtons } from './segmented';

/** `.utabs` (topbar.js:26): underline tabs, one pressed at a time. */
export function UTabs<T extends string>(props: ToggleGroupProps<T>): React.JSX.Element {
  return (
    <div className="utabs">
      <ToggleButtons {...props} />
    </div>
  );
}
