import { Icon } from '@/design/icons';
import { Select } from '@/design/select';

/** `select(k, label, opts)` / `pick(...)` (leave.js:9): a filter dropdown whose empty option is `label`. */
export function FilterSelect({
  label,
  options,
  value,
  onChange,
  empty = label,
  dataFilter,
}: {
  label: string;
  options: readonly (string | { value: string; label: string })[];
  value: string;
  onChange: (v: string) => void;
  /** Text of the empty option, e.g. "My leave" for the employee picker. */
  empty?: string;
  dataFilter?: string;
}): React.JSX.Element {
  return (
    <Select
      filter
      dataFilter={dataFilter}
      label={label}
      placeholder={empty}
      options={options}
      value={value}
      onChange={onChange}
    />
  );
}

/** `searchBox(ph)` (leave.js:11). */
export function SearchBox({
  placeholder,
  value,
  onChange,
}: {
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
}): React.JSX.Element {
  return (
    <label className="search sm">
      <Icon name="search" size={16} />
      <span className="sr">{placeholder}</span>
      <input
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.currentTarget.value);
        }}
      />
    </label>
  );
}
