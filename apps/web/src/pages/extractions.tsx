import React, { useEffect, useMemo, useState } from "react";
import {
  useListExtractions,
  useGetExtraction,
  getGetExtractionQueryKey,
  type ListExtractionsParams,
  type Extraction,
} from "@workspace/api-client-react";
import { format, parseISO } from "date-fns";
import {
  CheckCircle2,
  XCircle,
  Search,
  Clock,
  FileJson,
  Layers,
  Loader2,
  ShieldCheck,
  ShieldAlert,
  ShieldOff,
  RefreshCw,
  Users,
  Hourglass,
  Inbox,
  Sparkles,
  Download,
  X as XIcon,
  ChevronDown,
} from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CodeBlock } from "@/components/ui/code-block";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocation } from "wouter";
import { PipelineView } from "@/components/pipeline/PipelineView";
import { outcomeOf, resultOf } from "@/lib/outcome";
import { AuditTrail, attemptsFromEvents } from "@/components/pipeline/AuditTrail";

// Same rule and colours as the Recent Extractions list on the dashboard.
function ResultIcon({ ext, className }: { ext: Parameters<typeof resultOf>[0]; className: string }) {
  const { tone } = resultOf(ext);
  if (tone === "review") return <Inbox className={`${className} text-amber-500`} />;
  if (tone === "ok") return <CheckCircle2 className={`${className} text-green-500`} />;
  return <XCircle className={`${className} text-destructive`} />;
}

type StatusFilter = "all" | "success" | "error";
type SourceFilter = "all" | "api" | "playground" | "demo";
type SchemaValidFilter = "all" | "true" | "false";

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

export function Extractions() {
  const [location] = useLocation();

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [source, setSource] = useState<SourceFilter>("all");
  const [schemaValid, setSchemaValid] = useState<SchemaValidFilter>("all");
  const [documentType, setDocumentType] = useState("");
  const [debouncedDocType, setDebouncedDocType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [pages, setPages] = useState<Extraction[][]>([]);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Open drawer if URL has ?focus=...
  useEffect(() => {
    const url = new URL(window.location.href);
    const focus = url.searchParams.get("focus");
    if (focus) setSelectedId(focus);
  }, [location]);

  // Debounce free-text inputs.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedDocType(documentType.trim()), 300);
    return () => clearTimeout(t);
  }, [documentType]);

  // Reset paging whenever any filter changes — we're starting from the top.
  useEffect(() => {
    setPages([]);
    setCursor(undefined);
  }, [debouncedSearch, status, source, schemaValid, debouncedDocType, from, to]);

  const params = useMemo<ListExtractionsParams>(() => {
    const p: ListExtractionsParams = { limit: 50 };
    if (cursor) p.cursor = cursor;
    if (debouncedSearch) p.search = debouncedSearch;
    if (status !== "all") p.status = status;
    if (source !== "all") p.source = source;
    if (schemaValid !== "all") p.schemaValid = schemaValid;
    if (debouncedDocType) p.documentType = debouncedDocType;
    if (from) p.from = new Date(from).toISOString();
    if (to) p.to = new Date(to).toISOString();
    return p;
  }, [cursor, debouncedSearch, status, source, schemaValid, debouncedDocType, from, to]);

  const { data: page, isLoading, isFetching } = useListExtractions(params);

  // Append the new page to our accumulator. Avoid double-appending the same
  // cursor in StrictMode by keying on the response identity.
  useEffect(() => {
    if (!page) return;
    setPages((prev) => {
      // If cursor is undefined we're starting fresh: replace with first page.
      if (!cursor) return [page.items];
      // Otherwise append (dedupe by reference — prev page array vs new).
      if (prev.length > 0 && prev[prev.length - 1] === page.items) return prev;
      return [...prev, page.items];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const flat = useMemo(() => pages.flat(), [pages]);

  const { data: detail, isLoading: loadingDetail } = useGetExtraction(
    selectedId || "",
    {
      query: {
        enabled: !!selectedId,
        queryKey: getGetExtractionQueryKey(selectedId || ""),
      },
    },
  );

  const [detailTab, setDetailTab] = useState("pipeline");
  useEffect(() => setDetailTab("pipeline"), [selectedId]);

  const formatCurrency = (cents: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 4,
    }).format(cents / 100);

  const clearFilters = () => {
    setSearch("");
    setStatus("all");
    setSource("all");
    setSchemaValid("all");
    setDocumentType("");
    setFrom("");
    setTo("");
  };

  const hasActiveFilters =
    !!search ||
    status !== "all" ||
    source !== "all" ||
    schemaValid !== "all" ||
    !!documentType ||
    !!from ||
    !!to;

  const loadMore = () => {
    if (page?.nextCursor) setCursor(page.nextCursor);
  };

  const exportCsv = () => {
    if (flat.length === 0) return;
    const header = [
      "id",
      "filename",
      "documentType",
      "status",
      "source",
      "schemaValid",
      "createdAt",
      "latencyMs",
      "pages",
      "inputTokens",
      "outputTokens",
      "costCents",
    ];
    const lines = [header.join(",")];
    for (const r of flat) {
      lines.push(
        [
          csvCell(r.id),
          csvCell(r.filename),
          csvCell(r.documentType),
          csvCell(r.status),
          csvCell(r.source),
          csvCell(r.schemaValid),
          csvCell(r.createdAt),
          csvCell(r.latencyMs),
          csvCell(r.pages),
          csvCell(r.inputTokens),
          csvCell(r.outputTokens),
          csvCell(r.costCents),
        ].join(","),
      );
    }
    downloadBlob(
      `extractions-${Date.now()}.csv`,
      lines.join("\n"),
      "text/csv",
    );
  };

  const exportNdjson = () => {
    if (flat.length === 0) return;
    const lines = flat.map((r) => JSON.stringify(r));
    downloadBlob(
      `extractions-${Date.now()}.ndjson`,
      lines.join("\n"),
      "application/x-ndjson",
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Extractions
          </h1>
          <p className="text-muted-foreground mt-1">
            Log of all documents processed through the API and Playground.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={flat.length === 0}
          >
            <Download className="h-4 w-4 mr-2" /> CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={exportNdjson}
            disabled={flat.length === 0}
          >
            <Download className="h-4 w-4 mr-2" /> NDJSON
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
            <div className="md:col-span-4">
              <label className="text-xs text-muted-foreground">Search filename / id</label>
              <div className="relative">
                <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
                <Input
                  className="pl-8"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="e.g. invoice.pdf"
                />
              </div>
            </div>
            <div className="md:col-span-2">
              <label className="text-xs text-muted-foreground">Status</label>
              <Select value={status} onValueChange={(v) => setStatus(v as StatusFilter)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="success">Success</SelectItem>
                  <SelectItem value="error">Error</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2">
              <label className="text-xs text-muted-foreground">Source</label>
              <Select value={source} onValueChange={(v) => setSource(v as SourceFilter)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="api">API</SelectItem>
                  <SelectItem value="playground">Playground</SelectItem>
                  <SelectItem value="demo">Demo</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2">
              <label className="text-xs text-muted-foreground">Schema</label>
              <Select
                value={schemaValid}
                onValueChange={(v) => setSchemaValid(v as SchemaValidFilter)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any</SelectItem>
                  <SelectItem value="true">Valid only</SelectItem>
                  <SelectItem value="false">Mismatch only</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2">
              <label className="text-xs text-muted-foreground">Doc type</label>
              <Input
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                placeholder="e.g. invoice"
              />
            </div>
            <div className="md:col-span-3">
              <label className="text-xs text-muted-foreground">From</label>
              <Input
                type="datetime-local"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>
            <div className="md:col-span-3">
              <label className="text-xs text-muted-foreground">To</label>
              <Input
                type="datetime-local"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
            <div className="md:col-span-6 flex items-end justify-end">
              {hasActiveFilters && (
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  <XIcon className="h-4 w-4 mr-1" /> Clear filters
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {isLoading && flat.length === 0 ? (
            <div className="p-6 space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : flat.length > 0 ? (
            <div className="relative w-full overflow-auto [scrollbar-width:thin]">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead className="w-9 sm:w-[50px]"></TableHead>
                    <TableHead>Filename</TableHead>
                    <TableHead className="hidden md:table-cell">Type</TableHead>
                    <TableHead className="hidden sm:table-cell">Source</TableHead>
                    <TableHead>Schema</TableHead>
                    <TableHead>Review</TableHead>
                    <TableHead className="hidden md:table-cell">Date</TableHead>
                    <TableHead className="hidden lg:table-cell text-right">Latency</TableHead>
                    <TableHead className="hidden lg:table-cell text-right">Pages</TableHead>
                    <TableHead className="hidden lg:table-cell text-right">Tokens</TableHead>
                    <TableHead className="hidden sm:table-cell text-right">Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {flat.map((ext) => (
                    <TableRow
                      key={ext.id}
                      className="cursor-pointer hover:bg-muted/50 group"
                      onClick={() => setSelectedId(ext.id)}
                    >
                      <TableCell>
                        <ResultIcon ext={ext} className="h-5 w-5" />
                      </TableCell>
                      <TableCell
                        className="font-medium max-w-[110px] sm:max-w-[200px] truncate"
                        title={ext.filename || ext.id}
                      >
                        {ext.filename || ext.id}
                      </TableCell>
                      <TableCell className="hidden md:table-cell capitalize">
                        {ext.documentType?.replace(/_/g, " ") || "Auto"}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <Badge
                          variant="outline"
                          className="text-[10px] uppercase font-mono"
                        >
                          {ext.source}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {ext.schemaValid === true ? (
                          <span className="inline-flex items-center gap-1 text-xs text-green-600 dark:text-green-400">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            valid
                            {(ext.retryCount ?? 0) > 0 && (
                              <RefreshCw className="h-3 w-3 opacity-60" />
                            )}
                          </span>
                        ) : ext.reviewStatus === "approved" ? (
                          // Approval re-checks the correction, so it passes.
                          <span
                            className="inline-flex items-center gap-1 text-xs text-green-600 dark:text-green-400"
                            title="The reviewer's correction passes the schema"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            valid
                          </span>
                        ) : ext.schemaValid === false ? (
                          <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            mismatch
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground/60">
                            <ShieldOff className="h-3.5 w-3.5" />
                            skipped
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {ext.reviewStatus === "pending" ? (
                          <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                            <Hourglass className="h-3.5 w-3.5" />
                            queued
                          </span>
                        ) : ext.reviewStatus === "in_progress" ? (
                          <span className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400">
                            <Loader2 className="h-3.5 w-3.5" />
                            in review
                          </span>
                        ) : ext.reviewStatus === "approved" ? (
                          <span className="inline-flex items-center gap-1 text-xs text-green-600 dark:text-green-400">
                            <Sparkles className="h-3.5 w-3.5" />
                            corrected
                          </span>
                        ) : ext.reviewStatus === "rejected" ? (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <XCircle className="h-3.5 w-3.5" />
                            rejected
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground/40">—</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-muted-foreground whitespace-nowrap">
                        {format(parseISO(ext.createdAt), "MMM d, h:mm:ss a")}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-right font-mono text-muted-foreground">
                        {ext.latencyMs}ms
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-right">{ext.pages}</TableCell>
                      <TableCell className="hidden lg:table-cell text-right font-mono text-muted-foreground tabular-nums">
                        {(ext.inputTokens + ext.outputTokens).toLocaleString()}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell text-right font-mono">
                        {formatCurrency(ext.costCents)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="flex items-center justify-center p-4 border-t">
                {page?.nextCursor ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={loadMore}
                    disabled={isFetching}
                  >
                    {isFetching ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <ChevronDown className="h-4 w-4 mr-2" />
                    )}
                    Load more
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {flat.length} extraction{flat.length === 1 ? "" : "s"} · end of list
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="text-center py-20 flex flex-col items-center">
              <Search className="h-12 w-12 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium text-foreground">
                No extractions found
              </h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                {hasActiveFilters
                  ? "Try clearing or loosening your filters."
                  : "API calls and playground tests will appear here."}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Drawer open={!!selectedId} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DrawerContent className="h-[85vh] max-h-[85vh]">
          <div className="mx-auto w-full max-w-5xl h-full flex flex-col">
            <DrawerHeader className="shrink-0 border-b pb-4 px-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <DrawerTitle className="text-xl sm:text-2xl font-bold flex items-center gap-3 break-all text-left">
                  {detail && <ResultIcon ext={detail} className="h-6 w-6 shrink-0" />}
                  {detail?.filename || detail?.id || (
                    <Skeleton className="h-8 w-48 inline-block" />
                  )}
                </DrawerTitle>
                {/* A div, not the default p: the badge and the skeleton are divs,
                    and a div inside a p is invalid HTML. */}
                <DrawerDescription asChild className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium">
                  <div>
                  {detail ? (
                    <>
                      <span className="flex items-center gap-1.5 whitespace-nowrap">
                        <Clock className="h-4 w-4" />{" "}
                        {format(parseISO(detail.createdAt), "MMM d, yyyy h:mm:ss a")}
                      </span>
                      <span className="hidden sm:inline">•</span>
                      <span className="whitespace-nowrap">
                        ID:{" "}
                        <code className="font-mono bg-muted px-1.5 py-0.5 rounded text-xs">
                          {detail.id}
                        </code>
                      </span>
                      <span className="hidden sm:inline">•</span>
                      <Badge variant="outline">
                        {detail.source === "api" ? "API" : "Playground"}
                      </Badge>
                    </>
                  ) : (
                    <Skeleton className="h-5 w-64" />
                  )}
                  </div>
                </DrawerDescription>
              </div>
              {detail && (
                <div className="flex flex-wrap gap-6 text-left sm:text-right">
                  <div>
                    <p className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">
                      Latency
                    </p>
                    <p className="font-mono text-lg">{detail.latencyMs}ms</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">
                      Pages
                    </p>
                    <p className="font-mono text-lg">{detail.pages}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">
                      Tokens
                    </p>
                    <p className="font-mono text-lg">
                      {(detail.inputTokens + detail.outputTokens).toLocaleString()}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-0.5 font-mono">
                      {detail.inputTokens.toLocaleString()} in ·{" "}
                      {detail.outputTokens.toLocaleString()} out
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">
                      Cost
                    </p>
                    <p className="font-mono text-lg text-primary">
                      {formatCurrency(detail.costCents)}
                    </p>
                  </div>
                </div>
              )}
            </DrawerHeader>

            <div className="flex-1 overflow-hidden p-6 bg-muted/20">
              {loadingDetail ? (
                <div className="h-full flex items-center justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : detail ? (
                <Tabs value={detailTab} onValueChange={setDetailTab} className="h-full flex flex-col">
                  {detail.schemaValid === true && (
                    <div className="shrink-0 mb-3 flex items-center gap-2 rounded-md border border-green-500/30 bg-green-500/10 px-3 py-2 text-sm text-green-700 dark:text-green-400">
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                      <span className="font-medium">Schema validated</span>
                      {(detail.retryCount ?? 0) > 0 && (
                        <Badge
                          variant="outline"
                          className="ml-auto border-green-500/40 text-green-700 dark:text-green-400 text-[10px] gap-1"
                        >
                          <RefreshCw className="h-3 w-3" /> passed on the retry
                        </Badge>
                      )}
                    </div>
                  )}
                  {detail.reviewStatus === "approved" && detail.correctedData && (
                    <div className="shrink-0 mb-3 rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm text-primary">
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 shrink-0" />
                        <span className="font-medium">Reviewer approved</span>
                        {(detail.reviewPremiumCents ?? 0) > 0 && (
                          <span className="opacity-80">
                            Review premium billed: {formatCurrency(detail.reviewPremiumCents ?? 0)}.
                          </span>
                        )}
                      </div>
                      {detail.reviewNote && (
                        <p className="mt-1 ml-6 text-xs italic opacity-80">
                          {detail.reviewNote}
                        </p>
                      )}
                    </div>
                  )}
                  {detail.reviewStatus === "pending" && (
                    <div className="shrink-0 mb-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400 flex items-center gap-2">
                      <Hourglass className="h-4 w-4 shrink-0" />
                      <span className="font-medium">Waiting in the review queue.</span>
                      <span className="opacity-80">Nothing is billed while it waits.</span>
                    </div>
                  )}
                  {detail.reviewStatus === "rejected" && (
                    <div className="shrink-0 mb-3 rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <XCircle className="h-4 w-4 shrink-0" />
                        <span className="font-medium">Reviewer rejected this extraction</span>
                        <span className="opacity-80">Nothing was billed.</span>
                      </div>
                      {detail.reviewNote && (
                        <p className="mt-1 ml-6 text-xs italic">{detail.reviewNote}</p>
                      )}
                    </div>
                  )}
                  {detail.schemaValid === false && detail.reviewStatus !== "approved" && (
                    <div className="shrink-0 mb-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span className="font-medium">Failed the schema check.</span>
                        <span className="opacity-80">{detail.costCents === 0 ? "Not billed." : "Billed after the free failures ran out."}</span>
                      </div>
                      {detail.validationErrors && detail.validationErrors.length > 0 && (
                        <ul className="mt-2 ml-6 list-disc space-y-0.5 text-xs font-mono opacity-90">
                          {detail.validationErrors.slice(0, 8).map((e, i) => (
                            <li key={i}>{e}</li>
                          ))}
                          {detail.validationErrors.length > 8 && (
                            <li className="list-none italic opacity-70">
                              + {detail.validationErrors.length - 8} more…
                            </li>
                          )}
                        </ul>
                      )}
                    </div>
                  )}
                  <TabsList className="shrink-0 self-start mb-4 max-w-full overflow-x-auto">
                    <TabsTrigger value="pipeline" className="gap-2">
                      <RefreshCw className="hidden sm:block h-4 w-4" /> Pipeline
                    </TabsTrigger>
                    <TabsTrigger value="result" className="gap-2">
                      <FileJson className="hidden sm:block h-4 w-4" /> Result
                    </TabsTrigger>
                    {detail.reviewStatus === "approved" && detail.correctedData && (
                      <TabsTrigger value="corrected" className="gap-2">
                        <Users className="hidden sm:block h-4 w-4" /> Corrected
                      </TabsTrigger>
                    )}
                    <TabsTrigger value="schema" className="gap-2">
                      <Layers className="hidden sm:block h-4 w-4" /> Schema
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="pipeline" className="m-0 flex-1 min-h-0 overflow-y-auto">
                    <div className="grid gap-4 lg:grid-cols-2">
                      <div className="rounded-md border border-border bg-card p-4">
                        <PipelineView
                          attempts={attemptsFromEvents(detail.events)}
                          outcome={outcomeOf(attemptsFromEvents(detail.events), detail.reviewStatus)}
                          filename={detail.filename ?? detail.id}
                          replayKey={detail.id}
                        />
                      </div>
                      <div className="rounded-md border border-border bg-card p-4">
                        <div className="mb-3 text-sm font-medium text-foreground">Audit trail</div>
                        <AuditTrail events={detail.events} />
                      </div>
                    </div>
                  </TabsContent>

                  <div className={`flex-1 min-h-0 bg-[#1E1E1E] rounded-md border border-border overflow-hidden ${detailTab === "pipeline" ? "hidden" : ""}`}>
                    <ScrollArea className="h-full">
                      <TabsContent value="result" className="m-0 p-4 min-h-full">
                        {detail.status === "error" ? (
                          <div className="text-destructive font-mono text-sm whitespace-pre-wrap">
                            Error: {detail.errorMessage}
                          </div>
                        ) : detail.resultJson ? (
                          <CodeBlock
                            language="json"
                            value={JSON.stringify(detail.resultJson, null, 2)}
                            className="border-0 bg-transparent"
                          />
                        ) : (
                          <div className="text-muted-foreground italic">
                            No result data available.
                          </div>
                        )}
                      </TabsContent>
                      <TabsContent value="corrected" className="m-0 p-4 min-h-full">
                        {detail.correctedData ? (
                          <CodeBlock
                            language="json"
                            value={JSON.stringify(detail.correctedData, null, 2)}
                            className="border-0 bg-transparent"
                          />
                        ) : (
                          <div className="text-muted-foreground italic">
                            No corrected payload yet.
                          </div>
                        )}
                      </TabsContent>
                      <TabsContent value="schema" className="m-0 p-4 min-h-full">
                        {detail.schemaJson ? (
                          <CodeBlock
                            language="json"
                            value={JSON.stringify(detail.schemaJson, null, 2)}
                            className="border-0 bg-transparent"
                          />
                        ) : (
                          <div className="text-muted-foreground italic">
                            No schema was sent with this request.
                          </div>
                        )}
                      </TabsContent>
                    </ScrollArea>
                  </div>
                </Tabs>
              ) : null}
            </div>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
