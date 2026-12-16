import * as React from "react";
import { Sparkles, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import ExportPdfButton from "@/components/resume/ExportPdfButton";
import { cn, formatDateTime, relativeTime } from "@/lib/utils";

export default function VersionSidebar({
  resume,
  versions,
  activeVersion,
  activeMeta,
  displayedAnalysis,
  analysesCount,
  onSelectVersion,
  onOpenAnalyze,
  onTabChange,
}) {
  const activeVersionNumber = activeVersion.versionNumber;

  return (
    <aside className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>Version history</CardTitle>
            <CardDescription>Every version is permanent</CardDescription>
          </div>
          <Badge variant="neutral">{versions.length}</Badge>
        </CardHeader>
        <CardContent className="space-y-1.5">
          {versions.map((version, index) => {
            const active = version.id === activeVersion.id;
            return (
              <button
                key={version.id}
                type="button"
                onClick={() => onSelectVersion(version.id)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-all",
                  active
                    ? "border-primary/30 bg-primary/5 shadow-[inset_0_0_0_1px_var(--primary)]"
                    : "border-transparent hover:border-border hover:bg-secondary/40",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg text-[10px] font-bold",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  V{version.versionNumber}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[11.5px] font-semibold">
                      {version.source === "upload" ? "Uploaded resume" : "AI rewrite"}
                    </span>
                    {index === 0 && (
                      <span className="rounded bg-success/10 px-1 text-[8px] font-bold uppercase text-success">
                        latest
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-muted-foreground">
                    <span>{relativeTime(version.createdAt)}</span>
                    {version.source === "ai_rewrite" && (
                      <>
                        <span>·</span>
                        <span>{version.appliedRewriteIds?.length || 0} rewrites</span>
                      </>
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Version facts</CardTitle>
          <CardDescription>V{activeVersionNumber} details</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-[11px]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Created</span>
            <span className="text-right font-medium">{formatDateTime(activeVersion.createdAt)}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Source</span>
            <span className="font-medium">
              {activeVersion.source === "upload" ? "Original PDF" : "AI rewrite"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Parent</span>
            <span className="font-medium">
              {activeMeta?.parentVersionId
                ? `Version ${
                    versions.find((version) => version.id === activeMeta.parentVersionId)
                      ?.versionNumber || "—"
                  }`
                : "None"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Analyses on version</span>
            <span className="font-medium">{analysesCount}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Applied rewrites</span>
            <span className="font-medium">{activeVersion.appliedRewriteIds?.length || 0}</span>
          </div>
        </CardContent>
      </Card>

      <Card className="border-primary/20 bg-gradient-to-br from-primary/8 via-card to-chart-3/8">
        <CardHeader>
          <CardTitle>Next best step</CardTitle>
          <CardDescription>
            {!displayedAnalysis
              ? "Score this version against your target role."
              : displayedAnalysis.bulletRewrites?.length
                ? "Apply the rewrites you trust as a new version."
                : "Re-analyze to generate fresh rewrites."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!displayedAnalysis ? (
            <Button size="sm" onClick={onOpenAnalyze}>
              <Sparkles className="size-3.5" />
              Run analysis
            </Button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => onTabChange("rewrites")}>
                <Wand2 className="size-3.5" />
                Review rewrites
              </Button>
              <ExportPdfButton
                resume={resume}
                version={activeVersion}
                size="sm"
                label="Download"
              />
            </div>
          )}
        </CardContent>
      </Card>
    </aside>
  );
}
