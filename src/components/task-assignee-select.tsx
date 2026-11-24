import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TaskAssigneeOption } from "@/hooks/use-assignable-team";

export function TaskAssigneeSelect({ value, onChange, options, id, className, disabled }: {
  value: string | null;
  onChange: (value: string | null) => void;
  options: TaskAssigneeOption[];
  id?: string;
  className?: string;
  disabled?: boolean;
}) {
  const matching = value && options.find((option) => option.email.toLowerCase() === value.toLowerCase());
  const selected = (matching && matching.email) || value || "__unassigned";
  return (
    <Select value={selected} onValueChange={(next) => onChange(next === "__unassigned" ? null : next)} disabled={disabled}>
      <SelectTrigger id={id} aria-label="Assignee" className={className}>
        <SelectValue placeholder="Unassigned" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__unassigned">Unassigned</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.email} value={option.email}>
            {options.some((other) => other.email !== option.email && other.name === option.name)
              ? `${option.name} (${option.email})` : option.name}
          </SelectItem>
        ))}
        {value && !matching && <SelectItem value={value} disabled>{value}</SelectItem>}
      </SelectContent>
    </Select>
  );
}
