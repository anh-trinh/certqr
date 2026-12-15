import type { Saved } from "./loaders.ts";

interface TemplatePickerProps {
  library: { id: string; name: string }[];
  saved: Saved[];
  value: string;
  onChange: (choice: string) => void;
}

export function TemplatePicker(props: TemplatePickerProps) {
  const { library, saved, value, onChange } = props;
  return (
    <div className="field">
      <label htmlFor="template-picker">Template</label>
      <select
        id="template-picker"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Choose a template</option>
        {library.map((entry) => (
          <option key={entry.id} value={`library:${entry.id}`}>
            {entry.name}
          </option>
        ))}
        {saved.map((entry) => (
          <option
            key={entry.id}
            value={`saved:${entry.id}:${String(entry.version)}`}
          >
            {`${entry.name} (version ${String(entry.version)})`}
          </option>
        ))}
      </select>
    </div>
  );
}
