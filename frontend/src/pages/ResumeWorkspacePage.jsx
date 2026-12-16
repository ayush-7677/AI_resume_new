import * as React from "react";
import {
  BarChart3,
  CalendarDays,
  ChevronRight,
  CircleAlert,
  Clock3,
  Download,
  FileText,
  GitBranch,
  GitCompareArrows,
  Layers3,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
  Wand2,
} from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import AtsScoreCard from "@/components/analysis/AtsScoreCard";
import BulletRewritesPanel from "@/components/analysis/BulletRewritesPanel";
import DimensionBreakdown from "@/components/analysis/DimensionBreakdown";
import IssuesList from "@/components/analysis/IssuesList";
import KeywordChips from "@/components/analysis/KeywordChips";
import StrengthsList from "@/components/analysis/StrengthsList";
import DiffViewerTab from "@/components/resume/DiffViewerTab";
import ExportPdfButton from "@/components/resume/ExportPdfButton";
import StructuredResumeView from "@/components/resume/StructuredResumeView";
import VersionSelector from "@/components/resume/VersionSelector";
import VersionSidebar from "@/components/resume/VersionSidebar";
import { AnalyzeVersionDialog, DeleteResumeDialog } from "@/components/resume/WorkspaceDialogs";
import {
  AnalysisEmptyState,
  RewritesEmptyState,
  WorkspaceSkeleton,
} from "@/components/resume/WorkspaceStates";
import { useAuth } from "@/hooks/useAuth";
import {
  useAnalyzeResume,
  useCreateVersion,
  useDeleteResume,
  useResume,
} from "@/hooks/useResumes";
import { getErrorMessage } from "@/api/client";
import { cn, formatDateTime, relativeTime, scoreColor } from "@/lib/utils";

const tabs = [
  { id: "analysis", label: "Analysis", icon: BarChart3 },
  { id: "rewrites", label: "Rewrites", icon: Wand2 },
  { id: "resume", label: "Resume", icon: FileText },
  { id: "diff", label: "Diff", icon: GitCompareArrows },
];

export default function ResumeWorkspacePage() {
  const { resumeId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const requestedVersionId = searchParams.get("versionId") || "";
  const tab = tabs.some((item) => item.id === searchParams.get("tab"))
    ? searchParams.get("tab")
    : "analysis";

  const resumeQuery = useResume(resumeId, requestedVersionId || undefined);
  const { data, isLoading, isError, error, refetch, isFetching } = resumeQuery;

  const analyze = useAnalyzeResume();
  const createVersion = useCreateVersion();
  const deleteResume = useDeleteResume();

  const [analyzeOpen, setAnalyzeOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [targetRole, setTargetRole] = React.useState(user?.targetRoleDefault || "");

  const resume = data?.resume;
  const versions = data?.versions || [];
  const activeVersion = data?.activeVersion;
  const latestVersion = versions[0];

  const displayedAnalysis = React.useMemo(() => {
    if (!activeVersion) return null;
    if (analyze.data?.analysis?.versionId === activeVersion.id) {
      return analyze.data.analysis;
    }
    return data?.latestAnalysis || null;
  }, [activeVersion, analyze.data, data?.latestAnalysis]);

  React.useEffect(() => {
    if (!analyzeOpen) return;
    setTargetRole(
      user?.targetRoleDefault ||
        displayedAnalysis?.targetRole ||
        activeVersion?.structuredData?.basics?.headline ||
        "",
    );
  }, [analyzeOpen, user?.targetRoleDefault, displayedAnalysis?.targetRole]);

  const setTab = (nextTab) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", nextTab);
    if (activeVersion?.id) next.set("versionId", activeVersion.id);
    setSearchParams(next, { replace: true });
  };

  const selectVersion = (versionId) => {
    const next = new URLSearchParams(searchParams);
    next.set("versionId", versionId);
    if (!next.get("tab")) next.set("tab", "analysis");
    setSearchParams(next, { replace: true });
    analyze.reset();
  };

  const runAnalysis = async () => {
    if (!activeVersion) return;
    try {
      await analyze.mutateAsync({
        resumeId,
        versionId: activeVersion.id,
        targetRole: targetRole.trim() || undefined,
      });
      setAnalyzeOpen(false);
      setTab("analysis");
      toast.success("Analysis complete. Here is the honest teardown.");
    } catch (err) {
      toast.error(getErrorMessage(err, "Analysis failed. Please try again."));
    }
  };

  const applyRewrites = async (payload) => {
    if (!activeVersion || !displayedAnalysis) {
      toast.error("Run an analysis before applying rewrites.");
      return;
    }

    try {
      const result = await createVersion.mutateAsync({
        resumeId,
        baseVersionId: activeVersion.id,
        analysisId: displayedAnalysis.id,
        ...payload,
      });
      const nextVersion = result.version;
      const next = new URLSearchParams(searchParams);
      next.set("versionId", nextVersion.id);
      next.set("tab", "resume");
      setSearchParams(next, { replace: true });
      analyze.reset();
      toast.success(
        `Version ${nextVersion.versionNumber} created with ${
          nextVersion.appliedRewriteIds?.length || 0
        } accepted rewrite${nextVersion.appliedRewriteIds?.length === 1 ? "" : "s"}.`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not create the new version."));
    }
  };

  const handleDelete = async () => {
    try {
      await deleteResume.mutateAsync(resumeId);
      toast.success("Resume and all versions deleted.");
      navigate("/dashboard");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not delete this resume."));
    }
  };

  if (isLoading) return <WorkspaceSkeleton />;

  if (isError) {
    return (
      <Card className="mx-auto mt-10 max-w-xl p-8 text-center">
        <CircleAlert className="mx-auto size-8 text-destructive" />
        <p className="mt-3 font-display text-xl font-semibold">Could not open this resume</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {error?.response?.data?.message || "The resume may have been deleted or moved."}
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="outline" onClick={() => refetch()}>
            <RefreshCw className="size-4" />
            Retry
          </Button>
          <Link to="/dashboard">
            <Button variant="ghost">Back to dashboard</Button>
          </Link>
        </div>
      </Card>
    );
  }

  if (!resume || !activeVersion) return null;

  const activeVersionNumber = activeVersion.versionNumber;
  const isLatest = !latestVersion || activeVersion.id === latestVersion.id;
  const activeMeta = versions.find((version) => version.id === activeVersion.id);
  const isAnalyzing = analyze.isPending;
  const isApplying = createVersion.isPending;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <Link to="/dashboard" className="transition-colors hover:text-foreground">
          Dashboard
        </Link>
        <ChevronRight className="size-3" />
        <Link to="/versions" className="transition-colors hover:text-foreground">
          Resumes
        </Link>
        <ChevronRight className="size-3" />
        <span className="max-w-[240px] truncate text-foreground">{resume.title}</span>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">
              <FileText className="size-3" />
              V{activeVersionNumber} of {resume.latestVersionNumber}
            </Badge>
            {isLatest ? (
              <Badge variant="success">Latest</Badge>
            ) : (
              <Badge variant="warning">Historical version</Badge>
            )}
            {activeVersion.source === "ai_rewrite" && (
              <Badge variant="default">
                <Sparkles className="size-3" />
                AI rewrite
              </Badge>
            )}
            {resume.latestScore !== null && resume.latestScore !== undefined && (
              <Badge variant="neutral">
                <Target className="size-3" />
                Latest score{" "}
                <span style={{ color: scoreColor(resume.latestScore) }}>{resume.latestScore}</span>
              </Badge>
            )}
          </div>

          <h1 className="mt-2 truncate font-display text-2xl font-semibold tracking-tight sm:text-3xl">
            {resume.title}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <GitBranch className="size-3" />
              {versions.length} version{versions.length === 1 ? "" : "s"}
            </span>
            <span className="flex items-center gap-1.5">
              <Clock3 className="size-3" />
              Updated {relativeTime(resume.updatedAt)}
            </span>
            <span className="hidden truncate sm:inline">{resume.originalFileName}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <VersionSelector
            versions={versions}
            value={activeVersion.id}
            onChange={selectVersion}
          />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => refetch()}
            disabled={isFetching}
            aria-label="Refresh resume"
            title="Refresh"
          >
            <RefreshCw className={cn("size-4", isFetching && "animate-spin")} />
          </Button>
          <Button
            variant={displayedAnalysis ? "outline" : "default"}
            onClick={() => setAnalyzeOpen(true)}
            disabled={isAnalyzing}
          >
            {isAnalyzing ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Sparkles className="size-4" />
            )}
            {displayedAnalysis ? "Re-analyze" : "Analyze"}
          </Button>
          <ExportPdfButton resume={resume} version={activeVersion} />
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-destructive"
            onClick={() => setDeleteOpen(true)}
            aria-label="Delete resume"
            title="Delete resume"
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_312px]">
        <div className="min-w-0 space-y-4">
          <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-border bg-muted/40 p-1 scrollbar-thin">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-all",
                  tab === item.id
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <item.icon className="size-3.5" />
                {item.label}
                {item.id === "rewrites" && displayedAnalysis?.bulletRewrites?.length ? (
                  <span className="rounded bg-primary/10 px-1 text-[9px] font-bold text-primary">
                    {displayedAnalysis.bulletRewrites.length}
                  </span>
                ) : null}
              </button>
            ))}
            <div className="ml-auto hidden shrink-0 items-center gap-1.5 pr-1 text-[10px] text-muted-foreground sm:flex">
              <Layers3 className="size-3" />
              V{activeVersionNumber} · immutable
            </div>
          </div>

          {tab === "analysis" && (
            <div className="space-y-4">
              {!displayedAnalysis ? (
                <AnalysisEmptyState onAnalyze={() => setAnalyzeOpen(true)} />
              ) : (
                <>
                  <AtsScoreCard
                    analysis={displayedAnalysis}
                    onReanalyze={() => setAnalyzeOpen(true)}
                  />
                  <DimensionBreakdown dimensions={displayedAnalysis.dimensions} />
                  <div className="grid gap-4 lg:grid-cols-2">
                    <IssuesList issues={displayedAnalysis.issues} />
                    <StrengthsList strengths={displayedAnalysis.strengths} />
                  </div>
                  <KeywordChips
                    keywords={displayedAnalysis.keywords}
                    targetRole={displayedAnalysis.targetRole}
                  />
                  <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold">
                        {displayedAnalysis.bulletRewrites?.length || 0} rewrites are ready
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Accept only what is true, then save them as a new immutable version.
                      </p>
                    </div>
                    <Button size="sm" onClick={() => setTab("rewrites")}>
                      <Wand2 className="size-3.5" />
                      Review rewrites
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "rewrites" &&
            (displayedAnalysis ? (
              <BulletRewritesPanel
                analysis={displayedAnalysis}
                onApply={applyRewrites}
                isApplying={isApplying}
              />
            ) : (
              <RewritesEmptyState onAnalyze={() => setAnalyzeOpen(true)} />
            ))}

          {tab === "resume" && (
            <div className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-3">
                {[
                  {
                    icon: CalendarDays,
                    label: "Created",
                    value: formatDateTime(activeVersion.createdAt),
                  },
                  {
                    icon: GitBranch,
                    label: "Source",
                    value: activeVersion.source === "upload" ? "Original upload" : "AI rewrite",
                  },
                  {
                    icon: Sparkles,
                    label: "Applied rewrites",
                    value: `${activeVersion.appliedRewriteIds?.length || 0}`,
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center gap-2.5 rounded-xl border border-border bg-card/60 px-3 py-2.5"
                  >
                    <item.icon className="size-3.5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        {item.label}
                      </p>
                      <p className="truncate text-[11px] font-medium">{item.value}</p>
                    </div>
                  </div>
                ))}
              </div>
              <StructuredResumeView data={activeVersion.structuredData} title={resume.title} />
              <Card className="overflow-hidden">
                <CardHeader className="flex-row items-start justify-between gap-3">
                  <div>
                    <CardTitle>Raw text snapshot</CardTitle>
                    <CardDescription>
                      Exactly what an ATS parser receives for this version.
                    </CardDescription>
                  </div>
                  <Download className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/20 p-4 font-mono text-[11px] leading-relaxed text-muted-foreground scrollbar-thin">
                    {activeVersion.rawText}
                  </pre>
                </CardContent>
              </Card>
            </div>
          )}

          {tab === "diff" && <DiffViewerTab resumeId={resumeId} versions={versions} />}
        </div>

        <VersionSidebar
          resume={resume}
          versions={versions}
          activeVersion={activeVersion}
          activeMeta={activeMeta}
          displayedAnalysis={displayedAnalysis}
          analysesCount={data.analysesCount}
          onSelectVersion={selectVersion}
          onOpenAnalyze={() => setAnalyzeOpen(true)}
          onTabChange={setTab}
        />
      </div>

      <AnalyzeVersionDialog
        open={analyzeOpen}
        onOpenChange={setAnalyzeOpen}
        activeVersionNumber={activeVersionNumber}
        resumeTitle={resume.title}
        targetRole={targetRole}
        onTargetRoleChange={setTargetRole}
        onRunAnalysis={runAnalysis}
        isAnalyzing={isAnalyzing}
      />

      <DeleteResumeDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        resumeTitle={resume.title}
        versionCount={versions.length}
        onDelete={handleDelete}
        isDeleting={deleteResume.isPending}
      />
    </div>
  );
}
