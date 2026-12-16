import * as React from "react";
import {
  ArrowLeftRight,
  Columns2,
  GitCompareArrows,
  LoaderCircle,
  Minus,
  Plus,
  Rows3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import DiffHunkText from "@/components/resume/DiffHunkText";
import { useDiffSelection } from "@/hooks/useDiffSelection";
import { useDiff } from "@/hooks/useResumes";
import { cn } from "@/lib/utils";

export default function DiffViewerTab({ resumeId, versions = [] }) {
  const {
    fromVersionId,
    setFromVersionId,
    toVersionId,
    setToVersionId,
    mode,
    setMode,
    layout,
    setLayout,
    swap,
  } = useDiffSelection(versions);

  const diff = useDiff(resumeId, { fromVersionId, toVersionId, mode });
  const canCompare = versions.length > 1 && fromVersionId && toVersionId;
  const hunks = diff.data?.hunks || [];

  if (versions.length < 2) {
    return (
      <Card className="grid min-h-[300px] place-items-center p-8 text-center">
        <div>
          <GitCompareArrows className="mx-auto size-8 text-muted-foreground/50" />
          <p className="mt-3 text-sm font-medium">A diff needs two versions</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Apply at least one rewrite to create V2, then come back here.
          </p>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Version diff</CardTitle>
            <CardDescription>
              See exactly what changed between any two immutable versions.
            </CardDescription>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setMode("words")}
              className={cn(
                "rounded-lg px-2.5 py-1 text-[10px] font-medium transition-colors",
                mode === "words" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              Words
            </button>
            <button
              type="button"
              onClick={() => setMode("lines")}
              className={cn(
                "rounded-lg px-2.5 py-1 text-[10px] font-medium transition-colors",
                mode === "lines" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              Lines
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              From
            </label>
            <Select
              value={fromVersionId}
              onChange={(event) => setFromVersionId(event.target.value)}
              className="h-9 text-xs"
            >
              {versions.map((version) => (
                <option key={version.id} value={version.id}>
                  V{version.versionNumber} · {version.source === "upload" ? "Upload" : "AI rewrite"}
                </option>
              ))}
            </Select>
          </div>
          <Button variant="outline" size="icon" onClick={swap} aria-label="Swap versions" className="mb-0.5">
            <ArrowLeftRight className="size-4" />
          </Button>
          <div className="flex-1">
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              To
            </label>
            <Select
              value={toVersionId}
              onChange={(event) => setToVersionId(event.target.value)}
              className="h-9 text-xs"
            >
              {versions.map((version) => (
                <option key={version.id} value={version.id}>
                  V{version.versionNumber} · {version.source === "upload" ? "Upload" : "AI rewrite"}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">
              <Plus className="size-3" />
              {diff.data?.stats?.additions ?? 0} added
            </Badge>
            <Badge variant="danger">
              <Minus className="size-3" />
              {diff.data?.stats?.deletions ?? 0} removed
            </Badge>
            <Badge variant="neutral">
              {diff.data?.stats?.unchanged ?? 0} unchanged
            </Badge>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setLayout("inline")}
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 text-[10px]",
                layout === "inline" ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
            >
              <Rows3 className="size-3" />
              Inline
            </button>
            <button
              type="button"
              onClick={() => setLayout("side")}
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 text-[10px]",
                layout === "side" ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
            >
              <Columns2 className="size-3" />
              Side by side
            </button>
          </div>
        </div>

        {!canCompare || fromVersionId === toVersionId ? (
          <div className="grid h-40 place-items-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
            Choose two different versions to compare.
          </div>
        ) : diff.isLoading ? (
          <div className="flex h-40 items-center justify-center gap-2 rounded-xl border border-border text-xs text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            Building diff…
          </div>
        ) : diff.isError ? (
          <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-xs text-destructive">
            {diff.error?.response?.data?.message || "Could not build this diff."}
          </div>
        ) : layout === "side" ? (
          <div className="grid overflow-hidden rounded-xl border border-border md:grid-cols-2">
            <div className="border-b border-border bg-card p-4 md:border-b-0 md:border-r">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                V{diff.data?.fromVersion?.versionNumber} · removed / unchanged
              </p>
              <div className="max-h-[520px] overflow-auto scrollbar-thin">
                <DiffHunkText hunks={hunks} side="left" />
              </div>
            </div>
            <div className="bg-card p-4">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                V{diff.data?.toVersion?.versionNumber} · added / unchanged
              </p>
              <div className="max-h-[520px] overflow-auto scrollbar-thin">
                <DiffHunkText hunks={hunks} side="right" />
              </div>
            </div>
          </div>
        ) : (
          <div className="max-h-[560px] overflow-auto rounded-xl border border-border bg-card p-4 scrollbar-thin">
            <DiffHunkText hunks={hunks} />
          </div>
        )}

        <p className="mt-3 text-[10px] text-muted-foreground">
          Word mode is best for bullet edits; line mode exposes structural changes introduced by
          regenerating text.
        </p>
      </CardContent>
    </Card>
  );
}
