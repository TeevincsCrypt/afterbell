"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { pct, usd } from "@/lib/format";

/**
 * Chart palette (validated with the data-viz validator, light surface): Base blue leads, then a fixed
 * categorical order. Colors follow the entity (assigned by stable symbol order), never rank.
 * Several slots are < 3:1 on white, so every chart ships a legend with labels and a table view nearby.
 */
export const SERIES = ["#0052ff", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export const OTHER = "#a3adbd";
export const TARGET_INK = "#c9d3e3";

export function colorMap(symbols: string[]): Record<string, string> {
  return Object.fromEntries(symbols.map((s, i) => [s, i < SERIES.length ? SERIES[i] : OTHER]));
}

const tooltipBox = "rounded-xl border border-line bg-white/95 px-3 py-2 text-xs shadow-card backdrop-blur";

export function AllocationDonut({
  data,
  colors,
  centerLabel,
  centerValue,
  height = 200,
}: {
  data: { symbol: string; value: number }[];
  colors: Record<string, string>;
  centerLabel?: string;
  centerValue?: string;
  height?: number;
}) {
  const rows = data.filter((d) => d.value > 0);
  if (rows.length === 0) return <div className="flex items-center justify-center text-sm text-subtle" style={{ height }}>No allocation</div>;
  return (
    <div className="relative" style={{ height }}>
      <ResponsiveContainer>
        <PieChart>
          <Pie data={rows} dataKey="value" nameKey="symbol" innerRadius="68%" outerRadius="94%" paddingAngle={1.5} stroke="#ffffff" strokeWidth={2} isAnimationActive={false}>
            {rows.map((d) => (
              <Cell key={d.symbol} fill={colors[d.symbol] ?? OTHER} />
            ))}
          </Pie>
          <Tooltip
            content={({ active, payload }) =>
              active && payload?.length ? (
                <div className={tooltipBox}>
                  <span className="font-semibold text-ink">{payload[0].name}</span> <span className="text-muted">{pct(Number(payload[0].value))}</span>
                </div>
              ) : null
            }
          />
        </PieChart>
      </ResponsiveContainer>
      {(centerLabel || centerValue) && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          {centerValue && <span className="ab-num text-lg font-semibold text-ink">{centerValue}</span>}
          {centerLabel && <span className="text-[11px] text-muted">{centerLabel}</span>}
        </div>
      )}
    </div>
  );
}

export function Legend({ items, colors, columns = 2 }: { items: { symbol: string; value?: number | null }[]; colors: Record<string, string>; columns?: 1 | 2 }) {
  return (
    <ul className={columns === 2 ? "grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12.5px]" : "grid grid-cols-1 gap-y-1.5 text-[12.5px]"}>
      {items.map((i) => (
        <li key={i.symbol} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: colors[i.symbol] ?? OTHER }} />
          <span className="font-medium text-ink-2">{i.symbol}</span>
          {i.value != null && <span className="ab-num ml-auto text-muted">{pct(i.value)}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Current vs target weights, one group per asset. Two series: current (Base blue) and target (neutral). */
export function CurrentVsTarget({ rows, height = 220 }: { rows: { symbol: string; current: number; target: number }[]; height?: number }) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-4 text-[12px] text-muted">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-brand" /> Current</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: TARGET_INK }} /> Target</span>
      </div>
      <div style={{ height }}>
        <ResponsiveContainer>
          <BarChart data={rows} barGap={2} barCategoryGap="28%" margin={{ top: 8, right: 4, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke="#eef2f8" />
            <XAxis dataKey="symbol" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#5b6578" }} />
            <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#8a94a6" }} tickFormatter={(v) => `${v}%`} width={44} />
            <Tooltip
              cursor={{ fill: "rgba(0,82,255,0.04)" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className={tooltipBox}>
                    <div className="mb-1 font-semibold text-ink">{label}</div>
                    <div className="text-muted">Current <span className="ab-num font-medium text-ink">{pct(Number(payload[0].value))}</span></div>
                    <div className="text-muted">Target <span className="ab-num font-medium text-ink">{pct(Number(payload[1]?.value))}</span></div>
                    <div className="text-muted">Drift <span className="ab-num font-medium text-ink">{pct(Number(payload[0].value) - Number(payload[1]?.value), 1, true)}</span></div>
                  </div>
                ) : null
              }
            />
            <Bar dataKey="current" fill="#0052ff" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="target" fill={TARGET_INK} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Single-series value history. Only real recorded snapshots are plotted — nothing is interpolated. */
export function ValueHistory({ points, height = 200 }: { points: { t: string; value: number }[]; height?: number }) {
  if (points.length < 2) {
    return <div className="flex items-center justify-center rounded-xl bg-surface-2 text-center text-sm text-subtle" style={{ height }}>History appears once at least two portfolio snapshots exist.</div>;
  }
  const min = Math.min(...points.map((p) => p.value));
  const max = Math.max(...points.map((p) => p.value));
  const pad = (max - min) * 0.15 || max * 0.02;
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <AreaChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="ab-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0052ff" stopOpacity={0.18} />
              <stop offset="100%" stopColor="#0052ff" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#eef2f8" />
          <XAxis dataKey="t" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#8a94a6" }} minTickGap={36} tickFormatter={(t: string) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" })} />
          <YAxis domain={[min - pad, max + pad]} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#8a94a6" }} tickFormatter={(v) => usd(v, { compact: true })} width={64} />
          <Tooltip
            cursor={{ stroke: "#0052ff", strokeWidth: 1, strokeDasharray: "3 3" }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <div className={tooltipBox}>
                  <div className="text-muted">{new Date(String(payload[0].payload.t)).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</div>
                  <div className="ab-num font-semibold text-ink">{usd(Number(payload[0].value))}</div>
                </div>
              ) : null
            }
          />
          <Area type="monotone" dataKey="value" stroke="#0052ff" strokeWidth={2} fill="url(#ab-area)" dot={false} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Horizontal weight bar (before -> after) used in proposals. */
export function WeightShift({ symbol, before, after, target, color }: { symbol: string; before: number; after: number; target: number; color: string }) {
  const scale = (v: number) => `${Math.min(100, Math.max(0, v * 2))}%`; // 0-50% fills the track
  return (
    <div className="grid grid-cols-[52px_1fr_118px] items-center gap-3 text-[12.5px]">
      <span className="font-semibold text-ink-2">{symbol}</span>
      <div className="relative h-2.5 rounded-full bg-surface-2 ring-1 ring-line">
        <div className="absolute inset-y-0 left-0 rounded-full opacity-35" style={{ width: scale(before), background: color }} />
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: scale(after), background: color }} />
        <div className="absolute -top-1 h-4.5 w-0.5 rounded bg-navy" style={{ left: scale(target) }} title={`Target ${target}%`} />
      </div>
      <span className="ab-num text-right text-muted">
        {pct(before)} → <span className="font-semibold text-ink">{pct(after)}</span>
      </span>
    </div>
  );
}
