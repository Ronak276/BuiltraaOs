import { useEffect, useRef, useState } from "react";

/** US number grouping: 1234567.5 -> "1,234,567.5" */
export function groupNumber(raw: string): string {
  if (raw === "" || raw === "-") return raw;
  const negative = raw.trim().startsWith("-");
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (cleaned === "") return negative ? "-" : "";
  const [intPart, ...rest] = cleaned.split(".");
  const grouped = (intPart || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const decimals = rest.length ? `.${rest.join("").slice(0, 6)}` : raw.endsWith(".") ? "." : "";
  return `${negative ? "-" : ""}${grouped}${decimals}`;
}

export function parseNumeric(raw: string): string {
  return raw.replace(/,/g, "").replace(/[^0-9.\-]/g, "");
}

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  /** Current value as a plain string (unformatted) or number. */
  value: string | number | null | undefined;
  /** Fired on blur with the plain, unformatted string. */
  onCommit: (value: string) => void;
};

/**
 * Text input that displays US-grouped numbers (commas every three digits) when
 * idle and the plain number while the user is typing.
 */
export function NumericInput({ value, onCommit, className, ...rest }: Props) {
  const initial = value === null || value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(initial);
  const [focused, setFocused] = useState(false);
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(value === null || value === undefined ? "" : String(value));
  }, [value]);

  const shown = focused ? draft : groupNumber(draft);

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={shown}
      onFocus={(e) => {
        focusedRef.current = true;
        setFocused(true);
        rest.onFocus?.(e);
      }}
      onChange={(e) => setDraft(parseNumeric(e.target.value))}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          (e.target as HTMLInputElement).blur();
        }
        rest.onKeyDown?.(e);
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        setFocused(false);
        const plain = parseNumeric(draft);
        if (plain !== initial) onCommit(plain);
        rest.onBlur?.(e);
      }}
      className={className}
    />
  );
}
