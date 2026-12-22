// Controls used in more than one place.

export function Switch({ name, about, on, change }: { name: string; about?: string; on: boolean; change: (on: boolean) => void }) {
  return (
    <label class="setting">
      <span>
        <b>{name}</b>
        {about && <small>{about}</small>}
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={(event) => change(event.currentTarget.checked)} />
    </label>
  );
}

export function Pick<Value extends string | number>({ name, about, value, options, change }: {
  name: string;
  about?: string;
  value: Value;
  options: [value: Value, label: string][];
  change: (value: Value) => void;
}) {
  return (
    <label class="setting">
      <span>
        <b>{name}</b>
        {about && <small>{about}</small>}
      </span>
      <select value={value} onChange={(event) => change(options[event.currentTarget.selectedIndex]![0])}>
        {options.map(([option, label]) => (
          <option key={option} value={option}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
