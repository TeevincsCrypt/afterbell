"use client";

import { useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Bell, Check, Compass, Copy, Cpu, ExternalLink, Layers, Link2, Orbit, Shield, Sparkles, TrendingUp, X,
  Database, FlaskConical, CircleSlash, Globe,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge } from "./primitives";
import { explorerAddress, explorerTx } from "@/lib/config/chains";
import { shortAddr } from "@/lib/format";
import type { DataOrigin, FreshnessStatus } from "@/lib/types";

/** AfterBell spark — a soft four-point star rendered in Base blues. */
export function Spark({ size = 120, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" className={className} aria-hidden>
      <defs>
        <radialGradient id="ab-spark-core" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="35%" stopColor="#9cc3ff" />
          <stop offset="100%" stopColor="#0052ff" stopOpacity="0.0" />
        </radialGradient>
        <linearGradient id="ab-spark-petal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#c9dcff" />
          <stop offset="55%" stopColor="#5b93ff" />
          <stop offset="100%" stopColor="#0052ff" />
        </linearGradient>
        <filter id="ab-spark-blur" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <circle cx="60" cy="60" r="26" fill="#0052ff" opacity="0.18" filter="url(#ab-spark-blur)" />
      <path d="M60 6 C64 40 80 56 114 60 C80 64 64 80 60 114 C56 80 40 64 6 60 C40 56 56 40 60 6 Z" fill="url(#ab-spark-petal)" opacity="0.92" />
      <path d="M60 30 C62 50 70 58 90 60 C70 62 62 70 60 90 C58 70 50 62 30 60 C50 58 58 50 60 30 Z" fill="#ffffff" opacity="0.55" transform="rotate(45 60 60)" />
      <circle cx="60" cy="60" r="14" fill="url(#ab-spark-core)" />
    </svg>
  );
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span className="relative flex h-8 w-8 items-center justify-center rounded-[10px] bg-navy text-white shadow-pill">
        <Bell className="h-4 w-4" strokeWidth={2.2} />
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand" />
      </span>
      {!compact && <span className="text-[17px] font-semibold tracking-tight text-ink">AfterBell</span>}
    </span>
  );
}

const AVATARS: Record<string, typeof Bell> = { bell: Bell, cpu: Cpu, orbit: Orbit, shield: Shield, sparkles: Sparkles, trending: TrendingUp, layers: Layers, compass: Compass };

export function AgentAvatar({ avatar, size = "md", className }: { avatar: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const Icon = AVATARS[avatar] ?? Bell;
  const s = { sm: "h-7 w-7 rounded-lg", md: "h-10 w-10 rounded-xl", lg: "h-14 w-14 rounded-2xl" }[size];
  const i = { sm: "h-3.5 w-3.5", md: "h-5 w-5", lg: "h-6 w-6" }[size];
  return (
    <span className={cn("flex shrink-0 items-center justify-center bg-gradient-to-br from-brand-50 to-brand-100 text-brand ring-1 ring-brand-100", s, className)}>
      <Icon className={i} />
    </span>
  );
}

export const AVATAR_KEYS = Object.keys(AVATARS);
export function AvatarIcon({ avatar, className }: { avatar: string; className?: string }) {
  const Icon = AVATARS[avatar] ?? Bell;
  return <Icon className={className} />;
}

const ORIGIN: Record<DataOrigin, { label: string; tone: "blue" | "green" | "amber" | "neutral"; icon: ReactNode; title: string }> = {
  onchain: { label: "Onchain", tone: "blue", icon: <Link2 className="h-3 w-3" />, title: "Read directly from Base smart contracts" },
  api: { label: "API", tone: "green", icon: <Globe className="h-3 w-3" />, title: "From an external market-data provider" },
  simulated: { label: "Simulated", tone: "amber", icon: <FlaskConical className="h-3 w-3" />, title: "Demo simulation — not real data" },
  unavailable: { label: "Unavailable", tone: "neutral", icon: <CircleSlash className="h-3 w-3" />, title: "No data available" },
};

export function OriginBadge({ origin, className }: { origin: DataOrigin; className?: string }) {
  const o = ORIGIN[origin];
  return (
    <span title={o.title}>
      <Badge tone={o.tone} icon={o.icon} className={className}>
        {o.label}
      </Badge>
    </span>
  );
}

const FRESH: Record<FreshnessStatus, { label: string; tone: "green" | "blue" | "amber" | "red" | "neutral" | "violet" }> = {
  fresh: { label: "Fresh", tone: "green" },
  aging: { label: "Aging", tone: "amber" },
  stale: { label: "Stale", tone: "red" },
  market_closed: { label: "Market closed", tone: "violet" },
  unavailable: { label: "Unavailable", tone: "neutral" },
  simulated: { label: "Simulated", tone: "amber" },
};

export function FreshnessBadge({ status, title }: { status: FreshnessStatus; title?: string }) {
  const f = FRESH[status];
  return (
    <span title={title}>
      <Badge tone={f.tone}>{f.label}</Badge>
    </span>
  );
}

export function CopyButton({ value, className }: { value: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label="Copy"
      className={cn("rounded-md p-1 text-subtle transition hover:bg-surface-2 hover:text-ink", className)}
      onClick={() => {
        navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {done ? <Check className="h-3.5 w-3.5 text-up" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

export function Address({ value, chainId, kind = "address", className }: { value?: string | null; chainId?: number; kind?: "address" | "tx"; className?: string }) {
  if (!value) return <span className="text-subtle">—</span>;
  const href = kind === "tx" ? explorerTx(chainId, value) : explorerAddress(chainId, value);
  return (
    <span className={cn("inline-flex items-center gap-0.5 font-mono text-[12px] text-ink-2", className)}>
      {shortAddr(value, kind === "tx" ? 6 : 4)}
      <CopyButton value={value} />
      {href && (
        <a href={href} target="_blank" rel="noreferrer" className="rounded-md p-1 text-subtle hover:bg-surface-2 hover:text-brand" aria-label="Open in explorer">
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      )}
    </span>
  );
}

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  wide,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-navy/25 backdrop-blur-[2px] data-[state=open]:animate-fade-up" />
        <Dialog.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl border border-white bg-white p-6 shadow-float focus:outline-none",
            wide ? "max-w-3xl" : "max-w-lg",
          )}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-lg font-semibold tracking-tight text-ink">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-1 text-sm text-muted">{description}</Dialog.Description>}
            </div>
            <Dialog.Close className="rounded-full p-1.5 text-subtle hover:bg-surface-2 hover:text-ink" aria-label="Close">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>
          <div className="mt-5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function StoreBadge({ kind, durable }: { kind: string; durable: boolean }) {
  return (
    <Badge tone={durable ? "green" : "amber"} icon={<Database className="h-3 w-3" />}>
      {kind === "supabase" ? "Supabase" : durable ? "Local file store" : "Ephemeral store"}
    </Badge>
  );
}
