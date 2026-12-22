export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  return (
    <label className="check">
      <input type="checkbox" className="tick" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}
