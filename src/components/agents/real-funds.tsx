"use client";

import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/cn";

/** Explicit acknowledgement required before any real-funds action on Base mainnet. */
export function RealFundsConfirm({ checked, onChange, action, className }: { checked: boolean; onChange: (v: boolean) => void; action: string; className?: string }) {
  return (
    <div className={cn("rounded-2xl border border-down/25 bg-down-50/70 p-3.5 text-[13px] backdrop-blur-md", className)}>
      <div className="flex items-center gap-2 font-semibold text-down">
        <AlertTriangle className="h-4 w-4" /> Base mainnet — real funds
      </div>
      <p className="mt-1 text-ink-2/80">
        {action} uses real assets on Base. AfterBell&apos;s contracts are experimental and have not been independently audited. Only use amounts you can afford to lose. Nothing here is investment advice.
      </p>
      <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-ink-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#e5484d]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>I understand the risks and want to proceed.</span>
      </label>
    </div>
  );
}
