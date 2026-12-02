"use client";

import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

export const buttonStyles = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-all duration-150 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]",
  {
    variants: {
      variant: {
        primary: "glass-dark text-white shadow-pill hover:bg-navy/90",
        accent: "glass-blue text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45),inset_0_-1px_0_rgba(0,20,80,0.25),0_10px_24px_-8px_rgba(0,82,255,0.65)] hover:bg-brand-600/90",
        secondary: "glass-subtle text-ink-2 border shadow-soft hover:bg-white/70",
        soft: "bg-brand-50/70 text-brand-700 backdrop-blur-md shadow-soft hover:bg-brand-100/80",
        ghost: "text-muted hover:bg-white/50 hover:text-ink",
        danger: "glass-subtle text-down border border-down/30 shadow-soft hover:bg-down-50/80",
      },
      size: {
        sm: "h-8 px-3 text-[13px]",
        md: "h-10 px-4 text-sm",
        lg: "h-12 px-6 text-[15px]",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonStyles> {
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, ...props }, ref) => (
  <button ref={ref} className={cn(buttonStyles({ variant, size }), className)} disabled={disabled || loading} {...props}>
    {loading && <Loader2 className="h-4 w-4 animate-spin" />}
    {children}
  </button>
));
Button.displayName = "Button";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("glass rounded-2xl border shadow-card", className)} {...props} />;
}

export function CardHeader({ title, subtitle, action, icon, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 px-5 pt-5", className)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon && <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand">{icon}</div>}
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

const badgeTones = {
  neutral: "bg-white/50 text-muted border-white/70",
  blue: "bg-brand-50/75 text-brand-700 border-brand-100/80",
  green: "bg-up-50/75 text-up border-up/15",
  red: "bg-down-50/75 text-down border-down/15",
  amber: "bg-warn-50/80 text-warn border-warn/20",
  violet: "bg-violet-50/75 text-violet border-violet/15",
  dark: "bg-navy text-white border-navy",
};

export function Badge({ tone = "neutral", className, children, icon }: { tone?: keyof typeof badgeTones; className?: string; children: ReactNode; icon?: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap backdrop-blur-sm", badgeTones[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "glass-subtle h-11 w-full rounded-xl border px-3.5 text-sm text-ink placeholder:text-subtle shadow-soft transition focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand-100",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "glass-subtle min-h-[96px] w-full rounded-xl border px-3.5 py-3 text-sm text-ink placeholder:text-subtle shadow-soft transition focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand-100",
      className,
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export function Field({ label, hint, error, children, className }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-[13px] font-medium text-ink-2">{label}</span>
      {children}
      {error ? <span className="mt-1.5 block text-xs text-down">{error}</span> : hint ? <span className="mt-1.5 block text-xs text-subtle">{hint}</span> : null}
    </label>
  );
}

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange?: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cn("relative h-6 w-11 shrink-0 rounded-full shadow-[inset_0_1px_2px_rgba(0,30,90,0.2)] transition-colors disabled:cursor-not-allowed disabled:opacity-60", checked ? "bg-brand" : "bg-ink/15")}
    >
      <span className={cn("absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", checked && "translate-x-5")} />
    </button>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("ab-skeleton rounded-lg", className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-4 w-4 animate-spin text-brand", className)} />;
}

export function EmptyState({ icon, title, body, action, className }: { icon?: ReactNode; title: ReactNode; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {icon && <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand">{icon}</div>}
      <h4 className="text-[15px] font-semibold text-ink">{title}</h4>
      {body && <p className="mt-1.5 max-w-md text-sm text-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, badge, className }: { label: ReactNode; value: ReactNode; sub?: ReactNode; badge?: ReactNode; className?: string }) {
  return (
    <div className={cn("glass rounded-2xl border p-4 shadow-card", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="text-[12px] font-medium text-muted">{label}</span>
        {badge}
      </div>
      <div className="ab-num mt-2 text-[22px] font-semibold tracking-tight text-ink">{value}</div>
      {sub && <div className="mt-1 text-xs text-subtle">{sub}</div>}
    </div>
  );
}

export function ErrorNote({ error, className }: { error: unknown; className?: string }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <div className={cn("rounded-xl border border-down/20 bg-down-50 px-3.5 py-2.5 text-sm text-down", className)}>{msg}</div>;
}

export function Notice({ tone = "blue", title, children, icon, className }: { tone?: "blue" | "amber" | "green" | "red" | "neutral"; title?: ReactNode; children?: ReactNode; icon?: ReactNode; className?: string }) {
  const tones = {
    blue: "border-brand-100 bg-brand-50/70 text-brand-700",
    amber: "border-warn/20 bg-warn-50 text-warn",
    green: "border-up/15 bg-up-50 text-up",
    red: "border-down/20 bg-down-50 text-down",
    neutral: "border-line bg-surface-2 text-muted",
  };
  return (
    <div className={cn("flex gap-3 rounded-xl border px-3.5 py-3 text-[13px]", tones[tone], className)}>
      {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
      <div className="min-w-0">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cn(title && "mt-0.5", "text-ink-2/80")}>{children}</div>}
      </div>
    </div>
  );
}
