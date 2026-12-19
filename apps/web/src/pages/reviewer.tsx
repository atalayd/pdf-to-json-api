import React, { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow, parseISO } from "date-fns";
import {
  AlertTriangle,
  CheckCircle2,
  Hourglass,
  Loader2,
  Lock,
  ShieldAlert,
  Sparkles,
  Users,
  XCircle,
} from "lucide-react";

import {
  useListReviewQueue,
  useGetReviewItem,
  useClaimReviewItem,
  useSubmitReviewDecision,
  getListReviewQueueQueryKey,
  getGetReviewItemQueryKey,
  type ReviewQueueItem,
  type ReviewItemDetail,
  ApiError,
} from "@workspace/api-client-react";
import { Link } from "wouter";
import { motion, useReducedMotion } from "framer-motion";
import { AuditTrail } from "@/components/pipeline/AuditTrail";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { CodeBlock } from "@/components/ui/code-block";
import { useToast } from "@/hooks/use-toast";

function StatusBadge({ status }: { status: string | null | undefined }) {
  if (status === "pending")
    return (
      <Badge variant="outline" className="gap-1 border-amber-500/40 text-amber-600 dark:text-amber-400">
        <Hourglass className="h-3 w-3" /> queued
      </Badge>
    );
  if (status === "in_progress")
    return (
      <Badge variant="outline" className="gap-1 border-blue-500/40 text-blue-600 dark:text-blue-400">
        <Loader2 className="h-3 w-3" /> in review
      </Badge>
    );
  if (status === "approved")
    return (
      <Badge variant="outline" className="gap-1 border-green-500/40 text-green-600 dark:text-green-400">
        <Sparkles className="h-3 w-3" /> approved
      </Badge>
    );
  if (status === "rejected")
    return (
      <Badge variant="outline" className="gap-1 border-muted-foreground/40 text-muted-foreground">
        <XCircle className="h-3 w-3" /> rejected
      </Badge>
    );
  return null;
}

function ForbiddenCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Lock className="h-5 w-5 text-muted-foreground" />
          Reviewer access required
        </CardTitle>
        <CardDescription>
          The review queue is only available to accounts on the reviewer
          allowlist. Ask an administrator to add your email to{" "}
          <code className="font-mono text-xs">REVIEWER_EMAIL_ALLOWLIST</code>.
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

export function Reviewer() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const queueQuery = useListReviewQueue(undefined, {
    query: {
      retry: false,
      refetchInterval: 15_000,
      queryKey: getListReviewQueueQueryKey(),
    },
  });
  const isForbidden =
    queueQuery.isError &&
    (queueQuery.error as { status?: number } | undefined)?.status === 403;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailQuery = useGetReviewItem(selectedId ?? "", {
    query: {
      enabled: !!selectedId,
      queryKey: getGetReviewItemQueryKey(selectedId ?? ""),
      retry: false,
    },
  });
  const detail = detailQuery.data as ReviewItemDetail | undefined;

  const claim = useClaimReviewItem();
  const submit = useSubmitReviewDecision();

  const [correctedJson, setCorrectedJson] = useState<string>("");
  const [seedJson, setSeedJson] = useState<string>("");
  const [reviewNote, setReviewNote] = useState<string>("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [schemaErrors, setSchemaErrors] = useState<string[]>([]);
  const reduce = useReducedMotion() ?? false;

  // Seed the editor when a new detail loads.
  useEffect(() => {
    if (!detail) return;
    const seed =
      (detail.correctedData as unknown) ??
      (detail.resultJson as unknown) ??
      {};
    setCorrectedJson(JSON.stringify(seed, null, 2));
    setSeedJson(JSON.stringify(seed));
    setReviewNote(detail.reviewNote ?? "");
    setParseError(null);
    setSchemaErrors([]);
  }, [detail?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = (queueQuery.data ?? []) as ReviewQueueItem[];
  const pendingCount = useMemo(
    () => items.filter((i) => i.reviewStatus === "pending").length,
    [items],
  );
  const inProgressCount = useMemo(
    () => items.filter((i) => i.reviewStatus === "in_progress").length,
    [items],
  );

  const handleClaim = (id: string) => {
    claim.mutate(
      { id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: getListReviewQueueQueryKey(),
          });
          setSelectedId(id);
        },
        onError: (err: unknown) => {
          const message =
            err instanceof Error ? err.message : "Failed to claim item";
          toast({
            title: "Could not claim",
            description: message,
            variant: "destructive",
          });
        },
      },
    );
  };

  const validateJson = (raw: string): unknown | null => {
    try {
      const parsed = JSON.parse(raw);
      setParseError(null);
      return parsed;
    } catch (e) {
      setParseError(e instanceof Error ? e.message : "Invalid JSON");
      return null;
    }
  };

  const handleApprove = () => {
    if (!detail) return;
    const parsed = validateJson(correctedJson);
    if (parsed === null) return;
    if (typeof parsed !== "object" || Array.isArray(parsed)) {
      setParseError("Top-level value must be a JSON object");
      return;
    }
    // The model's answer is already known to break the schema, so there is
    // no point asking the server to check it again.
    if (JSON.stringify(parsed) === seedJson && !detail.correctedData && detail.validationErrors?.length) {
      setSchemaErrors(detail.validationErrors);
      return;
    }
    submit.mutate(
      {
        id: detail.id,
        data: {
          action: "approve",
          correctedData: parsed as Record<string, unknown>,
          note: reviewNote || undefined,
        },
      },
      {
        onSuccess: () => {
          setSchemaErrors([]);
          toast({
            title: "Approved",
            description: "Your correction passed the schema check and is saved.",
          });
          queryClient.invalidateQueries({
            queryKey: getListReviewQueueQueryKey(),
          });
          setSelectedId(null);
        },
        onError: (err: unknown) => {
          const body = err instanceof ApiError ? (err.data as { validationErrors?: unknown } | null) : null;
          if (err instanceof ApiError && err.status === 422 && Array.isArray(body?.validationErrors)) {
            setSchemaErrors(body.validationErrors.filter((e): e is string => typeof e === "string"));
            return;
          }
          const message =
            err instanceof Error ? err.message : "Could not submit the decision";
          toast({
            title: "Approve failed",
            description: message,
            variant: "destructive",
          });
        },
      },
    );
  };

  const handleReject = () => {
    if (!detail) return;
    submit.mutate(
      {
        id: detail.id,
        data: { action: "reject", note: reviewNote || undefined },
      },
      {
        onSuccess: () => {
          toast({
            title: "Rejected",
            description: "Nothing was billed.",
          });
          queryClient.invalidateQueries({
            queryKey: getListReviewQueueQueryKey(),
          });
          setSelectedId(null);
        },
        onError: (err: unknown) => {
          const message =
            err instanceof Error ? err.message : "Could not submit the decision";
          toast({
            title: "Reject failed",
            description: message,
            variant: "destructive",
          });
        },
      },
    );
  };

  if (isForbidden) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Review queue
          </h1>
          <p className="text-muted-foreground mt-1">
            Extractions that failed the schema check twice. Fix the JSON, then approve or reject.
          </p>
        </div>
        <ForbiddenCard />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Review queue
          </h1>
          <p className="text-muted-foreground mt-1">
            Extractions that failed the schema check twice. Fix the JSON, then approve or reject.
          </p>
        </div>
        <div className="flex gap-2">
          <Badge variant="outline" className="gap-1.5 text-sm py-1">
            <Hourglass className="h-3.5 w-3.5 text-amber-500" />
            {pendingCount} queued
          </Badge>
          <Badge variant="outline" className="gap-1.5 text-sm py-1">
            <Loader2 className="h-3.5 w-3.5 text-blue-500" />
            {inProgressCount} in review
          </Badge>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {queueQuery.isLoading ? (
            <div className="p-6 space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : items.length === 0 ? (
            <div className="text-center py-16 flex flex-col items-center">
              <CheckCircle2 className="h-12 w-12 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium text-foreground">
                Nothing to review
              </h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Run the trade confirmation sample in the{" "}
                <Link href="/playground" className="text-primary underline underline-offset-4">
                  Playground
                </Link>{" "}
                and it will show up here.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead>Status</TableHead>
                  <TableHead>Filename</TableHead>
                  <TableHead className="hidden md:table-cell">Type</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Errors</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Pages</TableHead>
                  <TableHead className="hidden md:table-cell">Age</TableHead>
                  <TableHead className="hidden lg:table-cell">Claimed by</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item, i) => (
                  <motion.tr
                    key={item.id}
                    initial={reduce ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: reduce ? 0 : i * 0.04, duration: 0.25 }}
                    className="border-b transition-colors hover:bg-muted/50"
                  >
                    <TableCell>
                      <StatusBadge status={item.reviewStatus} />
                    </TableCell>
                    <TableCell className="font-medium max-w-[140px] truncate sm:max-w-[260px]">
                      {item.filename ?? item.id}
                    </TableCell>
                    <TableCell className="hidden capitalize text-muted-foreground md:table-cell">
                      {item.documentType?.replace(/_/g, " ") ?? "—"}
                    </TableCell>
                    <TableCell className="hidden text-right font-mono text-amber-600 dark:text-amber-400 sm:table-cell">
                      {item.validationErrorCount}
                    </TableCell>
                    <TableCell className="hidden text-right font-mono text-muted-foreground lg:table-cell">
                      {item.pages}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground whitespace-nowrap text-sm md:table-cell">
                      {formatDistanceToNow(parseISO(item.createdAt), {
                        addSuffix: true,
                      })}
                    </TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                      {item.reviewClaimedByEmail ? (
                        <span className="block max-w-[180px] truncate" title={item.reviewClaimedByEmail}>
                          {item.reviewClaimedByEmail}
                        </span>
                      ) : item.reviewClaimedBy ? (
                        "Another reviewer"
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {item.reviewStatus === "pending" ? (
                        <Button
                          size="sm"
                          onClick={() => handleClaim(item.id)}
                          disabled={claim.isPending}
                        >
                          Claim
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedId(item.id)}
                        >
                          Open
                        </Button>
                      )}
                    </TableCell>
                  </motion.tr>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Drawer
        open={!!selectedId}
        onOpenChange={(open) => !open && setSelectedId(null)}
      >
        <DrawerContent className="h-[88vh]">
          <div className="mx-auto w-full max-w-6xl h-full flex flex-col">
            <DrawerHeader className="shrink-0 border-b">
              <DrawerTitle className="flex items-center gap-3">
                <Users className="h-5 w-5 text-primary" />
                {detail?.filename ?? detail?.id ?? (
                  <Skeleton className="h-6 w-48" />
                )}
                {detail && <StatusBadge status={detail.reviewStatus} />}
              </DrawerTitle>
              <DrawerDescription>
                {detail
                  ? `${detail.pages} page${detail.pages === 1 ? "" : "s"} · ${detail.validationErrorCount} validation error${detail.validationErrorCount === 1 ? "" : "s"} · created ${format(parseISO(detail.createdAt), "MMM d, yyyy h:mm a")}`
                  : "Loading…"}
              </DrawerDescription>
            </DrawerHeader>

            <div className="flex-1 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-2 gap-4 p-4 md:p-6 bg-muted/20">
              <div className="flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto">
                <div className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-500" />
                  Model's answer
                </div>
                <div className="h-56 lg:h-auto lg:flex-1 lg:min-h-[200px] shrink-0 rounded-md border border-border bg-[#1E1E1E] overflow-hidden">
                  <ScrollArea className="h-full">
                    {detail?.resultJson ? (
                      <CodeBlock
                        language="json"
                        value={JSON.stringify(detail.resultJson, null, 2)}
                        className="border-0 bg-transparent"
                      />
                    ) : (
                      <div className="p-4 text-muted-foreground italic">
                        No result data.
                      </div>
                    )}
                  </ScrollArea>
                </div>
                {detail?.validationErrors &&
                  detail.validationErrors.length > 0 && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs space-y-1.5 shrink-0">
                      <div className="font-medium text-amber-800">
                        Still wrong after the retry ({detail.validationErrors.length})
                      </div>
                      <ul className="space-y-1 font-mono text-amber-900">
                        {detail.validationErrors.map((e, i) => (
                          <li key={i} className="break-words">{e}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                <div className="rounded-md border border-border bg-card p-3 shrink-0">
                  <div className="mb-2 text-sm font-medium text-foreground">Audit trail</div>
                  <AuditTrail events={detail?.events} />
                </div>
              </div>

              <div className="flex flex-col gap-3 lg:min-h-0">
                <div className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Your correction
                </div>
                <Textarea
                  aria-label="Corrected JSON"
                  data-testid="review-editor"
                  className="min-h-[260px] lg:flex-1 lg:min-h-0 font-mono text-xs resize-none"
                  value={correctedJson}
                  onChange={(e) => {
                    setCorrectedJson(e.target.value);
                    setSchemaErrors([]);
                    if (parseError) validateJson(e.target.value);
                  }}
                  spellCheck={false}
                  placeholder="Edit the JSON so it matches the schema"
                />
                {schemaErrors.length > 0 && (
                  <motion.div
                    initial={reduce ? false : { opacity: 0, x: -4 }}
                    animate={reduce ? { opacity: 1 } : { opacity: 1, x: [0, -4, 4, -2, 0] }}
                    transition={{ duration: 0.35 }}
                    className="rounded-md border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800"
                    data-testid="review-schema-errors"
                  >
                    <div className="font-medium">Not saved. This still breaks the schema:</div>
                    <ul className="mt-1 space-y-0.5 font-mono">
                      {schemaErrors.map((e) => (
                        <li key={e} className="break-words">{e}</li>
                      ))}
                    </ul>
                  </motion.div>
                )}
                {parseError && (
                  <div className="rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive flex items-start gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span className="font-mono">{parseError}</span>
                  </div>
                )}
                <Input
                  aria-label="Reviewer note"
                  placeholder="Note for the audit trail (optional)"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                />
                <div className="flex gap-2 justify-end">
                  <Button
                    variant="ghost"
                    onClick={handleReject}
                    disabled={submit.isPending}
                  >
                    Reject
                  </Button>
                  <Button
                    onClick={handleApprove}
                    disabled={submit.isPending || !!parseError}
                  >
                    {submit.isPending ? "Saving" : "Approve"}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
