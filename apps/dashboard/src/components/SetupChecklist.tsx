import Link from "next/link";
import { Card } from "./ui";

export interface ChecklistStep {
  id: string;
  label: string;
  description: string;
  done: boolean;
  href: string;
}

/**
 * First-run checklist. The UI principles doc calls this out specifically as
 * the fix for the blank-canvas problem: an owner landing on an unconfigured
 * dashboard should be told what to do next, not handed an empty screen.
 *
 * It disappears entirely once every step is done rather than lingering as a
 * permanently-complete widget.
 */
export function SetupChecklist({ steps }: { steps: ChecklistStep[] }) {
  const done = steps.filter((step) => step.done).length;
  const percent = steps.length === 0 ? 100 : Math.round((done / steps.length) * 100);

  if (done === steps.length) return null;

  return (
    <Card className="mb-8 p-5">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold text-content">Finish setting up</h2>
          <p className="mt-0.5 text-sm text-content-faint">
            {done} of {steps.length} done
          </p>
        </div>
        <span className="text-sm font-semibold text-content-muted">{percent}%</span>
      </div>

      <div
        className="mb-5 h-1.5 overflow-hidden rounded-[999px] bg-surface-rail"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Setup progress"
      >
        <div
          className="h-full rounded-[999px] bg-success transition-[width] duration-[200ms]"
          style={{ width: `${percent}%` }}
        />
      </div>

      <ol className="space-y-1">
        {steps.map((step) => (
          <li key={step.id}>
            <Link
              href={step.href}
              className="flex items-start gap-3 rounded-[6px] px-2 py-2 transition-colors duration-[150ms] hover:bg-surface-raised"
            >
              <span
                aria-hidden
                className={
                  step.done
                    ? "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-success text-[10px] text-white"
                    : "mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 border-border-strong"
                }
              >
                {step.done ? "✓" : ""}
              </span>
              <span className="min-w-0">
                <span
                  className={
                    step.done
                      ? "block text-sm text-content-faint line-through"
                      : "block text-sm font-medium text-content-secondary"
                  }
                >
                  {step.label}
                </span>
                {!step.done && (
                  <span className="mt-0.5 block text-xs text-content-faint">
                    {step.description}
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
