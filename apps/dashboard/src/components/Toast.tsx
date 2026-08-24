"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cx } from "./ui";

/**
 * Toasts are the dashboard's default feedback channel.
 *
 * Per the UI principles: low-risk changes save silently and offer "Undo",
 * rather than interrupting with an "are you sure?" modal. Modals are reserved
 * for genuinely destructive actions.
 */

export interface ToastOptions {
  message: string;
  tone?: "neutral" | "success" | "danger";
  /** Renders an Undo affordance; the toast dismisses once invoked. */
  onUndo?: () => void | Promise<void>;
  durationMs?: number;
}

interface ActiveToast extends ToastOptions {
  id: number;
}

const ToastContext = createContext<((options: ToastOptions) => void) | null>(null);

export function useToast() {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error("useToast must be used inside <ToastProvider>.");
  return toast;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    setToasts((current) => [...current, { ...options, id }]);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        className="pointer-events-none fixed bottom-6 left-1/2 z-50 flex w-full max-w-md -translate-x-1/2 flex-col gap-2 px-4"
        // Announced without stealing focus.
        role="status"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <ToastRow key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastRow({ toast, onDismiss }: { toast: ActiveToast; onDismiss: () => void }) {
  // Undo needs a longer window than a plain confirmation.
  const duration = toast.durationMs ?? (toast.onUndo ? 8000 : 4000);

  useEffect(() => {
    const timer = setTimeout(onDismiss, duration);
    return () => clearTimeout(timer);
  }, [duration, onDismiss]);

  const tones = {
    neutral: "border-border",
    success: "border-success/40",
    danger: "border-danger/40",
  } as const;

  return (
    <div
      className={cx(
        "pointer-events-auto flex items-center justify-between gap-4 rounded-[8px] border",
        "bg-surface-overlay px-4 py-3 shadow-lg transition-all duration-[200ms]",
        tones[toast.tone ?? "neutral"],
      )}
    >
      <span className="text-sm text-content-secondary">{toast.message}</span>
      <div className="flex shrink-0 items-center gap-2">
        {toast.onUndo && (
          <button
            type="button"
            onClick={async () => {
              await toast.onUndo?.();
              onDismiss();
            }}
            className="text-sm font-semibold text-link hover:underline"
          >
            Undo
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="text-content-faint hover:text-content-secondary transition-colors duration-[150ms]"
        >
          ×
        </button>
      </div>
    </div>
  );
}
