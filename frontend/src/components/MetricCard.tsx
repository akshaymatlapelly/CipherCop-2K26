import React from "react";

export type MetricCardTone = "default" | "critical" | "warning" | "success";
export type MetricCardAccent = "blue" | "indigo" | "amber" | "critical" | "teal" | "success";

interface MetricCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: MetricCardTone;
  accent?: MetricCardAccent;
}

const ACCENT_STYLES: Record<
  MetricCardAccent,
  { badgeBg: string; borderTop: string; softGlow: string }
> = {
  blue: {
    badgeBg: "bg-gradient-to-br from-[#0C4BA0] to-[#1D6FE8] text-white",
    borderTop: "border-t-[#1D6FE8]",
    softGlow: "shadow-[0_4px_12px_rgba(29,111,232,0.28)]",
  },
  indigo: {
    badgeBg: "bg-gradient-to-br from-[#10325E] to-[#2559A7] text-white",
    borderTop: "border-t-[#2559A7]",
    softGlow: "shadow-[0_4px_12px_rgba(37,89,167,0.26)]",
  },
  amber: {
    badgeBg: "bg-gradient-to-br from-[#B45309] to-[#E5850A] text-white",
    borderTop: "border-t-[#E5850A]",
    softGlow: "shadow-[0_4px_12px_rgba(229,133,10,0.26)]",
  },
  critical: {
    badgeBg: "bg-gradient-to-br from-[#991B1B] to-[#DC2626] text-white",
    borderTop: "border-t-[#DC2626]",
    softGlow: "shadow-[0_4px_12px_rgba(220,38,38,0.28)]",
  },
  teal: {
    badgeBg: "bg-gradient-to-br from-[#0F526D] to-[#0891B2] text-white",
    borderTop: "border-t-[#0891B2]",
    softGlow: "shadow-[0_4px_12px_rgba(8,145,178,0.26)]",
  },
  success: {
    badgeBg: "bg-gradient-to-br from-[#116546] to-[#16A34A] text-white",
    borderTop: "border-t-[#16A34A]",
    softGlow: "shadow-[0_4px_12px_rgba(22,163,74,0.26)]",
  },
};

function resolveAccent(tone: MetricCardTone, accent?: MetricCardAccent): MetricCardAccent {
  if (accent) return accent;
  if (tone === "critical") return "critical";
  if (tone === "warning") return "amber";
  if (tone === "success") return "success";
  return "blue";
}

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  subtext,
  icon: Icon,
  tone = "default",
  accent,
}) => {
  const style = ACCENT_STYLES[resolveAccent(tone, accent)];

  return (
    <div
      className={`group rounded-lg border border-sentinel-border border-t-[3px] ${style.borderTop} bg-white p-3.5 shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <span className="block truncate text-[11px] font-semibold uppercase tracking-wider text-sentinel-muted">
            {label}
          </span>
          <p className="mt-1.5 font-mono text-2xl font-bold leading-none text-sentinel-navy">
            {value}
          </p>
        </div>

        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${style.badgeBg} ${style.softGlow} ring-1 ring-white/20 transition-transform duration-150 group-hover:scale-105`}
        >
          <Icon className="h-5 w-5 stroke-[2.1]" />
        </div>
      </div>

      {subtext && (
        <p className="mt-2.5 truncate border-t border-slate-100 pt-2 text-[11px] font-medium text-sentinel-muted">
          {subtext}
        </p>
      )}
    </div>
  );
};
