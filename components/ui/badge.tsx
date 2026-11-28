import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";
import type { PriorityLevel } from "@/constants";

type Tone = "neutral" | "accent" | "signal" | "caution";

const tones: Record<Tone, string> = {
  neutral: "border-line text-muted",
  accent: "border-accent/40 text-accent",
  signal: "border-signal/40 text-signal",
  caution: "border-caution/40 text-caution",
};

export function Badge({ tone = "neutral", className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium", tones[tone], className)} {...props} />;
}

const priorityTone: Record<PriorityLevel, Tone> = { High: "signal", Medium: "caution", Low: "neutral" };

export function PriorityBadge({ priority }: { priority: PriorityLevel }) {
  return <Badge tone={priorityTone[priority]}>{priority} priority</Badge>;
}
