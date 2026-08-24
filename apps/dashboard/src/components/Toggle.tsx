"use client";

import { cx } from "./ui";

/**
 * Discord uses toggle switches for every on/off setting, never checkboxes.
 * Matching that exactly is the point — see UI principles §2.
 */
export function Toggle({
  checked,
  onChange,
  disabled,
  label,
  busy,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  /** Accessible name, required when the switch has no visible label. */
  label: string;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative inline-flex h-6 w-10 shrink-0 items-center rounded-[999px]",
        "transition-colors duration-[150ms]",
        checked ? "bg-success" : "bg-surface-rail",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <span
        className={cx(
          "inline-block h-4 w-4 transform rounded-full bg-white shadow",
          "transition-transform duration-[150ms]",
          checked ? "translate-x-5" : "translate-x-1",
        )}
      />
    </button>
  );
}
