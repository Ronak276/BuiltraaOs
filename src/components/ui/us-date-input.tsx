import * as React from "react";
import { useState, useEffect } from "react";
import { Calendar as CalendarIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarPicker } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function toUsFormat(iso?: string | null): string {
  if (!iso) return "";
  const clean = String(iso).slice(0, 10);
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const [, y, m, d] = match;
  return `${m}/${d}/${y}`;
}

function parseUsToIso(usString: string): string | null {
  if (!usString) return null;
  const s = usString.trim();
  const match = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (match) {
    const m = parseInt(match[1], 10);
    const d = parseInt(match[2], 10);
    let y = parseInt(match[3], 10);
    if (y < 100) y += 2000;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  return null;
}

function dateToIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isoToDate(iso?: string | null): Date | undefined {
  if (!iso) return undefined;
  const clean = String(iso).slice(0, 10);
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  const dt = new Date(parseInt(match[1], 10), parseInt(match[2], 10) - 1, parseInt(match[3], 10));
  return isNaN(dt.getTime()) ? undefined : dt;
}

export interface USDateInputProps {
  value?: string | null;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
}

export function USDateInput({
  value,
  onChange,
  placeholder = "MM/DD/YYYY",
  className,
  disabled = false,
  id,
}: USDateInputProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(() => toUsFormat(value));

  useEffect(() => {
    setText(toUsFormat(value));
  }, [value]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value.replace(/[^\d/]/g, "");
    if (val.length === 2 && !val.includes("/")) val = val + "/";
    else if (val.length === 5 && val.split("/").length === 2) val = val + "/";
    val = val.slice(0, 10);
    setText(val);

    const iso = parseUsToIso(val);
    if (iso) {
      onChange(iso);
    } else if (!val) {
      onChange("");
    }
  };

  const handleBlur = () => {
    const iso = parseUsToIso(text);
    if (iso) {
      setText(toUsFormat(iso));
      onChange(iso);
    } else if (!text.trim()) {
      setText("");
      onChange("");
    } else {
      setText(toUsFormat(value));
    }
  };

  const handleCalendarSelect = (d: Date | undefined) => {
    if (!d) return;
    const iso = dateToIso(d);
    setText(toUsFormat(iso));
    onChange(iso);
    setOpen(false);
  };

  const selectedDate = isoToDate(value);

  return (
    <div className={cn("relative flex items-center", className)}>
      <Input
        id={id}
        type="text"
        disabled={disabled}
        value={text}
        onChange={handleTextChange}
        onBlur={handleBlur}
        placeholder={placeholder}
        className="pr-9 font-mono text-sm tracking-wide bg-background"
        maxLength={10}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            className="absolute right-0 h-full w-9 px-0 text-muted-foreground hover:text-foreground"
            tabIndex={-1}
            aria-label="Pick date from calendar"
          >
            <CalendarIcon className="size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0 z-50 bg-background border border-border shadow-xl rounded-2xl" align="end">
          <CalendarPicker
            mode="single"
            selected={selectedDate}
            onSelect={handleCalendarSelect}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
