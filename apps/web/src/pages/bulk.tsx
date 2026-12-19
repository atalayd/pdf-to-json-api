import React, { useCallback, useRef, useState } from "react";
import { Link } from "wouter";
import {
  playgroundExtract,
  useListSavedSchemas,
  useListSchemas,
  getSchema as fetchSchema,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { isRunnable, runBatch, summarize, type RowStatus } from "@/lib/batch";
import {
  UploadCloud,
  X,
  Play,
  Loader2,
  CheckCircle2,
  XCircle,
  Download,
  ShieldCheck,
  ShieldAlert,
  ShieldOff,
  FileText,
  ExternalLink,
  Inbox,
} from "lucide-react";

interface BulkRow {
  id: string;
  file: File;
  base64: string;
  status: RowStatus;
  extractionId?: string;
  latencyMs?: number;
  costCents?: number;
  schemaValid?: boolean | null;
  sentToReview?: boolean;
  errorMessage?: string;
  result?: Record<string, unknown> | null;
}

function SchemaMark({ valid }: { valid: boolean | null | undefined }) {
  if (valid === true) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-green-600 dark:text-green-400">
        <ShieldCheck className="h-3.5 w-3.5" /> valid
      </span>
    );
  }
  if (valid === false) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
        <ShieldAlert className="h-3.5 w-3.5" /> mismatch
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground/60">
      <ShieldOff className="h-3.5 w-3.5" /> no schema
    </span>
  );
}

const MAX_FILES = 50;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const CONCURRENCY = 3;

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      resolve(result.replace(/^data:application\/pdf;base64,/, ""));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function BulkUpload() {
  const { toast } = useToast();
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [running, setRunning] = useState(false);
  const [schemaSource, setSchemaSource] = useState<string>("none");
  const [resolvedSchema, setResolvedSchema] = useState<Record<string, unknown> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: savedSchemas } = useListSavedSchemas();
  const { data: templates } = useListSchemas();

  const handleSchemaSourceChange = async (val: string) => {
    setSchemaSource(val);
    if (val === "none") {
      setResolvedSchema(null);
      return;
    }
    if (val.startsWith("saved:")) {
      const id = val.slice("saved:".length);
      const found = savedSchemas?.find((s) => s.id === id);
      setResolvedSchema((found?.schemaJson as Record<string, unknown>) ?? null);
      return;
    }
    if (val.startsWith("template:")) {
      const name = val.slice("template:".length);
      try {
        const entry = await fetchSchema(name as Parameters<typeof fetchSchema>[0]);
        setResolvedSchema(entry.schema as Record<string, unknown>);
      } catch (err) {
        toast({
          title: "Couldn't load template",
          description: err instanceof Error ? err.message : "Try again",
          variant: "destructive",
        });
        setSchemaSource("none");
        setResolvedSchema(null);
      }
    }
  };

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const incoming = Array.from(files);
      const accepted: BulkRow[] = [];
      for (const f of incoming) {
        if (f.type !== "application/pdf") {
          toast({
            title: "Skipped non-PDF",
            description: f.name,
            variant: "destructive",
          });
          continue;
        }
        if (f.size > MAX_FILE_BYTES) {
          toast({
            title: "Skipped (>10 MB)",
            description: f.name,
            variant: "destructive",
          });
          continue;
        }
        if (rows.length + accepted.length >= MAX_FILES) {
          toast({
            title: `Limit reached`,
            description: `Max ${MAX_FILES} files per batch`,
            variant: "destructive",
          });
          break;
        }
        try {
          const base64 = await readAsBase64(f);
          accepted.push({
            id: `${Date.now()}-${accepted.length}-${f.name}`,
            file: f,
            base64,
            status: "pending",
          });
        } catch {
          toast({ title: "Failed to read", description: f.name, variant: "destructive" });
        }
      }
      if (accepted.length > 0) {
        setRows((prev) => [...prev, ...accepted]);
      }
    },
    [rows.length, toast],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      void addFiles(e.dataTransfer.files);
    },
    [addFiles],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const clearAll = () => setRows([]);

  const runBatchClick = async () => {
    if (running) return;
    // Pick the rows from the current render. Reading them inside a setRows
    // updater would leave the list empty here, because React runs updaters
    // later, during the next render.
    const targets = rows.filter(isRunnable);
    if (targets.length === 0) return;
    const targetIds = new Set(targets.map((r) => r.id));
    setRunning(true);
    setRows((prev) =>
      prev.map((r) =>
        targetIds.has(r.id) ? { ...r, status: "running", errorMessage: undefined } : r,
      ),
    );

    const outcomes = await runBatch(
      targets,
      (row) =>
        playgroundExtract({
          filename: row.file.name,
          fileBase64: row.base64,
          documentType: "auto",
          ...(resolvedSchema ? { schemaJson: resolvedSchema } : {}),
        }),
      (id, outcome) => {
        setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...outcome } : r)));
      },
      CONCURRENCY,
    );
    setRunning(false);
    const counts = summarize(outcomes);
    const parts = [`${counts.done} of ${outcomes.length} files done`];
    if (counts.sentToReview > 0) parts.push(`${counts.sentToReview} sent to review`);
    if (counts.failed > 0) parts.push(`${counts.failed} failed`);
    toast({
      title: "Batch finished",
      description: `${parts.join(", ")}.`,
      variant: counts.failed > 0 ? "destructive" : "default",
    });
  };

  const completed = rows.filter((r) => r.status === "success" || r.status === "error");
  const runnableCount = rows.filter(isRunnable).length;

  const exportCsv = () => {
    if (completed.length === 0) return;
    const header = [
      "filename",
      "extractionId",
      "status",
      "latencyMs",
      "costCents",
      "schemaValid",
      "errorMessage",
    ];
    const lines = [header.join(",")];
    for (const r of completed) {
      lines.push(
        [
          csvCell(r.file.name),
          csvCell(r.extractionId ?? ""),
          csvCell(r.status),
          csvCell(r.latencyMs ?? ""),
          csvCell(r.costCents ?? ""),
          csvCell(r.schemaValid ?? ""),
          csvCell(r.errorMessage ?? ""),
        ].join(","),
      );
    }
    downloadBlob(`bulk-${Date.now()}.csv`, lines.join("\n"), "text/csv");
  };

  const exportNdjson = () => {
    if (completed.length === 0) return;
    const lines = completed.map((r) =>
      JSON.stringify({
        filename: r.file.name,
        extractionId: r.extractionId,
        status: r.status,
        latencyMs: r.latencyMs,
        costCents: r.costCents,
        schemaValid: r.schemaValid,
        errorMessage: r.errorMessage,
        result: r.result ?? null,
      }),
    );
    downloadBlob(
      `bulk-${Date.now()}.ndjson`,
      lines.join("\n"),
      "application/x-ndjson",
    );
  };

  const downloadRow = (r: BulkRow) => {
    if (!r.result) return;
    downloadBlob(
      `${r.file.name.replace(/\.pdf$/i, "")}.json`,
      JSON.stringify(r.result, null, 2),
      "application/json",
    );
  };

  const totalCostCents = completed.reduce((acc, r) => acc + (r.costCents ?? 0), 0);
  const counts = summarize(completed);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Bulk Upload
        </h1>
        <p className="text-muted-foreground mt-1">
          Drop a folder of PDFs, pick a schema, run them through the same
          pipeline as the Playground. Up to {MAX_FILES} files per batch, 3
          concurrent.
        </p>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardContent
            className="p-0"
            onDragOver={handleDragOver}
            onDrop={handleDrop}
          >
            <div className="border-2 border-dashed border-border rounded-lg p-10 m-4 text-center hover:bg-muted/30 transition-colors cursor-pointer"
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadCloud className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
              <h3 className="font-medium">Drop PDFs here or click to browse</h3>
              <p className="text-sm text-muted-foreground mt-1">
                PDF only · max 10 MB each · max {MAX_FILES} per batch
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Schema</CardTitle>
            <CardDescription>Applied to every file in the batch.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Select value={schemaSource} onValueChange={handleSchemaSourceChange} disabled={running}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No schema (auto-extract)</SelectItem>
                {(savedSchemas ?? []).length > 0 && (
                  <>
                    <SelectItem value="__saved_header" disabled>
                      My schemas
                    </SelectItem>
                    {(savedSchemas ?? []).map((s) => (
                      <SelectItem key={s.id} value={`saved:${s.id}`}>
                        {s.isFavorite ? "★ " : ""}
                        {s.name}
                      </SelectItem>
                    ))}
                  </>
                )}
                {(templates ?? []).length > 0 && (
                  <>
                    <SelectItem value="__tpl_header" disabled>
                      Built-in schemas
                    </SelectItem>
                    {(templates ?? []).map((t) => (
                      <SelectItem key={t.name} value={`template:${t.name}`}>
                        {t.title}
                      </SelectItem>
                    ))}
                  </>
                )}
              </SelectContent>
            </Select>
            <Button
              className="w-full"
              onClick={runBatchClick}
              disabled={running || runnableCount === 0}
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Running…
                </>
              ) : rows.length > 0 && runnableCount === 0 ? (
                <>
                  <CheckCircle2 className="h-4 w-4 mr-2" /> All files done
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 mr-2" /> Run {runnableCount || ""} file
                  {runnableCount === 1 ? "" : "s"}
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      </div>

      {rows.length > 0 && (
        <Card>
          <CardHeader className="flex flex-col gap-3 space-y-0 pb-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="space-y-1.5">
              <CardTitle className="text-base">
                Batch ({rows.length} file{rows.length === 1 ? "" : "s"})
              </CardTitle>
              <CardDescription>
                {running ? (
                  `Running. ${completed.length} of ${rows.length} file${rows.length === 1 ? "" : "s"} finished.`
                ) : completed.length === 0 ? (
                  schemaSource === "none"
                    ? "Not run yet. Pick a schema if you want one, then press Run."
                    : "Not run yet. Press Run to check every file against this schema."
                ) : (
                  <>
                    {counts.done} done
                    {counts.sentToReview > 0 && ` · ${counts.sentToReview} sent to review`} ·{" "}
                    {counts.failed} failed · total cost{" "}
                    {(totalCostCents / 100).toLocaleString("en-US", {
                      style: "currency",
                      currency: "USD",
                      minimumFractionDigits: 4,
                    })}
                  </>
                )}
              </CardDescription>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={exportCsv}
                disabled={completed.length === 0}
              >
                <Download className="h-4 w-4 mr-2" /> CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={exportNdjson}
                disabled={completed.length === 0}
              >
                <Download className="h-4 w-4 mr-2" /> NDJSON
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={clearAll}
                disabled={running}
              >
                Clear
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="w-[40px]" />
                  <TableHead>File</TableHead>
                  <TableHead className="hidden sm:table-cell">Status</TableHead>
                  <TableHead className="hidden sm:table-cell">Schema</TableHead>
                  <TableHead className="hidden sm:table-cell text-right">Latency</TableHead>
                  <TableHead className="hidden sm:table-cell text-right">Cost</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      {r.status === "pending" && (
                        <FileText className="h-4 w-4 text-muted-foreground" />
                      )}
                      {r.status === "running" && (
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      )}
                      {r.status === "success" && !r.sentToReview && (
                        <CheckCircle2 className="h-4 w-4 text-green-500" />
                      )}
                      {r.status === "success" && r.sentToReview && (
                        <Inbox className="h-4 w-4 text-amber-500" />
                      )}
                      {r.status === "error" && (
                        <XCircle className="h-4 w-4 text-destructive" />
                      )}
                    </TableCell>
                    <TableCell
                      className="font-medium max-w-[180px] sm:max-w-[260px] truncate"
                      title={r.file.name}
                    >
                      {r.file.name}
                      {r.errorMessage && (
                        <p className="text-xs text-destructive truncate">
                          {r.errorMessage}
                        </p>
                      )}
                      {r.sentToReview && (
                        <Link
                          href="/reviewer"
                          className="block text-xs font-normal text-amber-700 underline-offset-2 hover:underline dark:text-amber-400"
                        >
                          Sent to the review queue
                        </Link>
                      )}
                      {r.status === "success" && !r.sentToReview && (
                        <span className="block font-normal sm:hidden">
                          <SchemaMark valid={r.schemaValid} />
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Badge
                        variant="outline"
                        className="text-[10px] uppercase font-mono"
                      >
                        {r.sentToReview ? "queued" : r.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {r.status === "success" || r.schemaValid != null || !resolvedSchema ? (
                        <SchemaMark valid={r.schemaValid} />
                      ) : r.status === "running" ? (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <ShieldCheck className="h-3.5 w-3.5" /> checking
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell text-right font-mono text-muted-foreground">
                      {r.latencyMs != null ? `${r.latencyMs}ms` : "—"}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell text-right font-mono">
                      {r.costCents != null
                        ? (r.costCents / 100).toLocaleString("en-US", {
                            style: "currency",
                            currency: "USD",
                            minimumFractionDigits: 4,
                          })
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        {r.status === "success" && r.extractionId && (
                          <Button asChild variant="ghost" size="icon" title="View">
                            <Link href={`/extractions?focus=${r.extractionId}`}>
                              <ExternalLink className="h-4 w-4" />
                            </Link>
                          </Button>
                        )}
                        {r.status === "success" && r.result && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => downloadRow(r)}
                            title="Download JSON"
                          >
                            <Download className="h-4 w-4" />
                          </Button>
                        )}
                        {(r.status === "pending" || r.status === "error") &&
                          !running && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => removeRow(r.id)}
                              title="Remove"
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
