import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Eye, EyeOff, Loader2, Lock, ShieldCheck, X } from "lucide-react";

interface AdminPinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onVerified: (pin: string) => void;
}

export function AdminPinModal({
  isOpen,
  onClose,
  onVerified,
}: AdminPinModalProps) {
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setPin("");
      setShowPin(false);
      setError(null);
      setIsSubmitting(false);
      return;
    }

    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = pin.trim();
    if (!trimmed) {
      setError("Please enter the Admin PIN.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/verify-pin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-pin": trimmed,
        },
        body: JSON.stringify({}),
      });

      let payload: { ok?: boolean; sessionToken?: string; error?: string } = {};
      try {
        payload = (await response.json()) as {
          ok?: boolean;
          sessionToken?: string;
          error?: string;
        };
      } catch {
        payload = {};
      }

      if (!response.ok || !payload.ok || !payload.sessionToken) {
        setError(payload.error || "Incorrect Admin PIN.");
        setIsSubmitting(false);
        inputRef.current?.select();
        return;
      }

      onVerified(payload.sessionToken);
    } catch {
      setError("Could not reach the server to verify the PIN. Please try again.");
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Unlock Supervisor Full Admin Mode"
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Supervisor Admin Access
              </h2>
              <p className="text-xs text-slate-500">
                Enter the Admin PIN to unlock editing & AI scanning.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close PIN dialog"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="admin-pin-input"
              className="mb-1 block text-[11px] font-semibold text-slate-600"
            >
              Admin PIN
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="admin-pin-input"
                type={showPin ? "text" : "password"}
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter PIN"
                disabled={isSubmitting}
                className={`w-full rounded-lg border bg-white py-2 pr-10 pl-3 font-mono text-sm tracking-widest text-slate-900 placeholder:font-sans placeholder:tracking-normal focus:outline-none disabled:opacity-60 ${
                  error
                    ? "border-red-400 focus:border-red-500"
                    : "border-slate-300 focus:border-blue-500"
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                aria-label={showPin ? "Hide PIN" : "Show PIN"}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                {showPin ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-1.5 text-xs font-medium text-red-700">
                {error}
              </p>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            Admin mode stays unlocked only for this browser tab until closed or
            locked again. Visitors can use{" "}
            <span className="font-semibold text-slate-700">
              Supervisor (Demo – Read-Only)
            </span>{" "}
            without a PIN.
          </p>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Verifying...
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Unlock Admin
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
