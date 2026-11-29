import React from "react";

interface ChartPanelProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const ChartPanel: React.FC<ChartPanelProps> = ({
  title,
  subtitle,
  actions,
  children,
  className = "",
}) => (
  <section className={`rounded border border-sentinel-border bg-white p-4 ${className}`}>
    <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="text-sm font-semibold text-sentinel-navy">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-sentinel-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
    {children}
  </section>
);
