import type { ReactNode } from "react";

/** Tailwind class merge without pulling in a dependency for it. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/**
 * Buttons mirror Discord's own: solid blurple for the single primary action on
 * a page, quiet grey for secondary, red reserved for destructive.
 */
const BUTTON_VARIANTS = {
  primary: "bg-blurple hover:bg-blurple-hover active:bg-blurple-active text-white",
  secondary:
    "bg-surface-raised hover:bg-border text-content-secondary border border-border",
  danger: "bg-danger hover:bg-danger-hover text-white",
  success: "bg-success hover:bg-success-hover text-white",
  ghost: "bg-transparent hover:bg-surface-raised text-content-muted",
} as const;

const BUTTON_SIZES = {
  sm: "h-8 px-3 text-xs",
  md: "h-9 px-4 text-sm",
  lg: "h-11 px-6 text-base",
} as const;

export function buttonClass(
  variant: keyof typeof BUTTON_VARIANTS = "primary",
  size: keyof typeof BUTTON_SIZES = "md",
  extra?: string,
): string {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-[6px] font-medium",
    "transition-colors duration-[150ms]",
    "disabled:opacity-50 disabled:cursor-not-allowed",
    BUTTON_VARIANTS[variant],
    BUTTON_SIZES[size],
    extra,
  );
}

export function Card({
  children,
  className,
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article";
}) {
  return (
    <Tag className={cx("rounded-[8px] bg-surface-nav border border-border", className)}>
      {children}
    </Tag>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "blurple" | "success" | "warning" | "danger";
}) {
  const tones = {
    neutral: "bg-surface-raised text-content-muted",
    blurple: "bg-blurple/15 text-blurple",
    success: "bg-success/15 text-success",
    warning: "bg-warning/15 text-warning",
    danger: "bg-danger/15 text-danger",
  } as const;
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-[999px] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

/**
 * Page header. The UI doc calls for one obvious primary action per screen, so
 * `action` is deliberately singular.
 */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-6 border-b border-border pb-5 mb-6">
      <div className="min-w-0">
        <h1 className="text-xl font-bold text-content">{title}</h1>
        {description && (
          <p className="mt-1 text-sm text-content-faint max-w-2xl">{description}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
}

/** Section within a settings page — the "quieter secondary settings" layer. */
export function Section({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="mb-8">
      <div className="flex items-center justify-between gap-4 mb-3">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-content-faint">
            {title}
          </h2>
          {description && <p className="mt-1 text-sm text-content-faint">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-[8px] border border-dashed border-border-strong p-10 text-center">
      <p className="text-sm font-semibold text-content-secondary">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-content-faint">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/** Skeleton screens, not spinners — Discord's own loading pattern. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton", className)} />;
}
