import * as React from "react";
import { Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/progress";

export function WorkspaceSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-4 w-48" />
      <div className="space-y-3">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-4 w-96" />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_312px]">
        <div className="space-y-4">
          <Skeleton className="h-10 w-full max-w-md rounded-xl" />
          <Skeleton className="h-[220px] rounded-2xl" />
          <Skeleton className="h-[280px] rounded-2xl" />
        </div>
        <Skeleton className="h-[400px] rounded-2xl" />
      </div>
    </div>
  );
}

export function AnalysisEmptyState({ onAnalyze }) {
  return (
    <Card className="relative overflow-hidden">
      <div className="hero-glow absolute inset-0 -z-10 opacity-70" />
      <div className="dot-pattern absolute inset-0 -z-10 opacity-20" />
      <div className="p-7 sm:p-10">
        <span className="grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-glow">
          <Sparkles className="size-6" />
        </span>
        <h2 className="mt-5 font-display text-2xl font-semibold tracking-tight">
          This version has not been roasted yet.
        </h2>
        <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">
          Set the role you are targeting. Gemini 2.5 Flash will score this exact version, list five
          issues, five strengths, keyword gaps and 10–15 truthful bullet rewrites.
        </p>
        <div className="mt-5 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
          {["Score out of 100", "Evidence for every issue", "Rewrites you approve one by one"].map(
            (item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-2.5 py-1"
              >
                <span className="size-1 rounded-full bg-primary" />
                {item}
              </span>
            ),
          )}
        </div>
        <Button className="mt-6" onClick={onAnalyze}>
          <Sparkles className="size-4" />
          Analyze this version
        </Button>
      </div>
    </Card>
  );
}

export function RewritesEmptyState({ onAnalyze }) {
  return (
    <Card className="grid min-h-[300px] place-items-center p-8 text-center">
      <div className="max-w-sm">
        <Wand2 className="mx-auto size-8 text-muted-foreground/50" />
        <p className="mt-3 font-display text-lg font-semibold">Rewrites need an analysis</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Run an ATS analysis first. Gemini will return safe, evidence-based bullet rewrites tied to
          this version.
        </p>
        <Button className="mt-4" size="sm" onClick={onAnalyze}>
          <Sparkles className="size-3.5" />
          Analyze this version
        </Button>
      </div>
    </Card>
  );
}
