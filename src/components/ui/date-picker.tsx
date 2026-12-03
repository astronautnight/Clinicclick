"use client";

import * as React from "react";
import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";
import type { Matcher } from "react-day-picker";

import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export interface DatePickerProps {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
  minDate?: Date | string;
  maxDate?: Date | string;
  disabledDates?: Matcher | Matcher[];
  fromYear?: number;
  toYear?: number;
  showTodayButton?: boolean;
  allowClear?: boolean;
  "aria-label"?: string;
}

/**
 * Parses a YYYY-MM-DD string or Date into a local-midnight Date
 * to avoid UTC-to-local timezone day shifts.
 */
export function parseLocalDate(val?: string | Date): Date | undefined {
  if (!val) return undefined;
  if (val instanceof Date) {
    return isNaN(val.getTime())
      ? undefined
      : new Date(val.getFullYear(), val.getMonth(), val.getDate());
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(val.trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const d = new Date(year, month, day);
    return isNaN(d.getTime()) ? undefined : d;
  }
  const fallback = new Date(val);
  return isNaN(fallback.getTime())
    ? undefined
    : new Date(fallback.getFullYear(), fallback.getMonth(), fallback.getDate());
}

export function DatePicker({
  value,
  onChange,
  placeholder = "Pick a date",
  id,
  className,
  disabled,
  minDate,
  maxDate,
  disabledDates,
  fromYear,
  toYear,
  showTodayButton = true,
  allowClear = false,
  "aria-label": ariaLabel,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const isMobile = useIsMobile();

  const selectedDate = React.useMemo(() => parseLocalDate(value), [value]);
  const parsedMinDate = React.useMemo(() => parseLocalDate(minDate), [minDate]);
  const parsedMaxDate = React.useMemo(() => parseLocalDate(maxDate), [maxDate]);

  const currentYear = new Date().getFullYear();
  const effectiveFromYear = fromYear ?? parsedMinDate?.getFullYear() ?? 1900;
  const effectiveToYear = toYear ?? parsedMaxDate?.getFullYear() ?? currentYear + 10;

  const disabledMatchers = React.useMemo(() => {
    const matchers: Matcher[] = [];
    if (parsedMinDate) matchers.push({ before: parsedMinDate });
    if (parsedMaxDate) matchers.push({ after: parsedMaxDate });
    if (disabledDates) {
      if (Array.isArray(disabledDates)) {
        matchers.push(...disabledDates);
      } else {
        matchers.push(disabledDates);
      }
    }
    return matchers.length > 0 ? matchers : undefined;
  }, [parsedMinDate, parsedMaxDate, disabledDates]);

  const today = React.useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const isTodayDisabled = React.useMemo(() => {
    if (parsedMinDate && today < parsedMinDate) return true;
    if (parsedMaxDate && today > parsedMaxDate) return true;
    return false;
  }, [today, parsedMinDate, parsedMaxDate]);

  const handleSelect = (date: Date | undefined) => {
    if (!date) return;
    onChange(format(date, "yyyy-MM-dd"));
    setOpen(false);
  };

  const triggerButton = (
    <Button
      id={id}
      type="button"
      variant="outline"
      disabled={disabled}
      aria-label={ariaLabel}
      aria-expanded={open}
      onClick={isMobile ? () => setOpen(true) : undefined}
      className={cn(
        "w-full justify-start text-left font-normal touch-manipulation",
        !selectedDate && "text-muted-foreground",
        className
      )}
    >
      <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
      <span className="truncate">
        {selectedDate ? format(selectedDate, "dd/MM/yyyy") : placeholder}
      </span>
    </Button>
  );

  const calendarContent = (
    <div className="flex flex-col items-center">
      <Calendar
        mode="single"
        selected={selectedDate}
        defaultMonth={selectedDate ?? (parsedMaxDate && today > parsedMaxDate ? parsedMaxDate : today)}
        onSelect={handleSelect}
        disabled={disabledMatchers}
        captionLayout="dropdown-buttons"
        fromYear={effectiveFromYear}
        toYear={effectiveToYear}
        initialFocus={!isMobile}
      />
      {(showTodayButton || allowClear) && (
        <div className="flex items-center justify-between w-full px-3 pb-3 pt-1 border-t border-border/50 gap-2">
          {showTodayButton ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isTodayDisabled}
              onClick={() => handleSelect(today)}
              className="h-8 text-xs font-medium touch-manipulation"
            >
              Today
            </Button>
          ) : (
            <span />
          )}
          {allowClear && selectedDate && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className="h-8 text-xs text-muted-foreground hover:text-foreground touch-manipulation"
            >
              Clear
            </Button>
          )}
        </div>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <>
        {triggerButton}
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent
            className="fixed inset-x-0 bottom-0 top-auto left-0 translate-x-0 translate-y-0 w-full max-w-none rounded-t-2xl rounded-b-none border-x-0 border-b-0 p-0 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] z-[60] max-h-[90dvh] overflow-y-auto overscroll-contain"
          >
            <DialogHeader className="px-4 pb-2 border-b border-border/50">
              <DialogTitle className="text-base font-semibold text-center">
                {placeholder === "Pick a date" ? "Select Date" : placeholder}
              </DialogTitle>
            </DialogHeader>
            <div className="flex justify-center px-2 pt-2 touch-manipulation">
              {calendarContent}
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <Popover modal={true} open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      <PopoverContent
        side="right"
        align="center"
        sideOffset={8}
        collisionPadding={16}
        avoidCollisions={true}
        className="w-auto p-0 z-[60] max-h-[calc(100vh-2rem)] overflow-y-auto"
      >
        {calendarContent}
      </PopoverContent>
    </Popover>
  );
}
