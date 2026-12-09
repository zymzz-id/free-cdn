"use client";

import type { ReactNode } from "react";

type Variant =
  | "default"
  | "emerald"
  | "cyan"
  | "amber"
  | "red"
  | "zinc";

const VARIANTS: Record<Variant, string> = {
  default: "border-zinc-700 bg-zinc-800 text-zinc-200",
  emerald: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  cyan: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  amber: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  red: "border-red-500/30 bg-red-500/10 text-red-300",
  zinc: "border-zinc-700 bg-zinc-900 text-zinc-400",
};

export function Badge({
  variant = "default",
  className = "",
  children,
}: {
  variant?: Variant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${VARIANTS[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
