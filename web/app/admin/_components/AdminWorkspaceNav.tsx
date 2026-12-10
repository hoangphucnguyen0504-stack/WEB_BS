export function AdminWorkspaceNav<T extends string>({ label, active, onChange, items }: {
  label: string;
  active: T;
  onChange: (value: T) => void;
  items: readonly (readonly [T, string])[];
}) {
  return (
    <nav className="adminWorkspaceNav catalogGroups" aria-label={label}>
      {items.map(([key, title]) => (
        <button key={key} type="button" className="admBtn" aria-pressed={active === key}
          onClick={() => onChange(key)}>{title}</button>
      ))}
    </nav>
  );
}
