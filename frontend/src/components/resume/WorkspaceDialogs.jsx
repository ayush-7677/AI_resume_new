import * as React from "react";
import { CircleAlert, FileText, LoaderCircle, Sparkles, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

const roleSuggestions = [
  "Senior Frontend Engineer",
  "Full-Stack Engineer",
  "Product Manager",
  "Data Engineer",
];

export function AnalyzeVersionDialog({
  open,
  onOpenChange,
  activeVersionNumber,
  resumeTitle,
  targetRole,
  onTargetRoleChange,
  onRunAnalysis,
  isAnalyzing,
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Analyze version {activeVersionNumber}</DialogTitle>
          <DialogDescription>
            The target role changes what “good” means. Gemini will score keywords, formatting,
            impact and clarity against this role.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-muted/30 p-3 text-[11px] text-muted-foreground">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5">
                <FileText className="size-3.5" />
                {resumeTitle}
              </span>
              <Badge variant="neutral">V{activeVersionNumber}</Badge>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="target-role">Target role</Label>
            <Input
              id="target-role"
              value={targetRole}
              onChange={(event) => onTargetRoleChange(event.target.value)}
              placeholder="e.g. Senior Full-Stack Engineer"
              maxLength={120}
              autoFocus
            />
            <div className="flex flex-wrap gap-1.5">
              {roleSuggestions.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => onTargetRoleChange(role)}
                  className="rounded-full border border-border bg-card px-2.5 py-1 text-[10px] text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground"
                >
                  {role}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Leave blank to use your saved default role or a general tech role.
            </p>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-warning/20 bg-warning/5 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" />
            Analysis uses an AI rate limit. Re-running replaces the latest score shown for this
            version, but older analyses stay in the audit trail.
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isAnalyzing}>
            Cancel
          </Button>
          <Button onClick={onRunAnalysis} disabled={isAnalyzing}>
            {isAnalyzing ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Sparkles className="size-4" />
            )}
            {isAnalyzing ? "Analyzing…" : "Run ATS analysis"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteResumeDialog({
  open,
  onOpenChange,
  resumeTitle,
  versionCount,
  onDelete,
  isDeleting,
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this resume?</DialogTitle>
          <DialogDescription>
            “{resumeTitle}” and all {versionCount} versions, analyses and diffs will be permanently
            removed. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-[11px] text-destructive">
          Export any version you want to keep before deleting.
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Keep resume
          </Button>
          <Button variant="destructive" onClick={onDelete} disabled={isDeleting}>
            {isDeleting ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Trash2 className="size-4" />
            )}
            {isDeleting ? "Deleting…" : "Delete forever"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
