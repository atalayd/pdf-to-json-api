import React, { useEffect, useState } from "react";
import {
  useListWebhooks,
  useCreateWebhook,
  useUpdateWebhook,
  useDeleteWebhook,
  useTestWebhook,
  useListWebhookDeliveries,
  useReplayWebhookDelivery,
  getListWebhooksQueryKey,
  getListWebhookDeliveriesQueryKey,
  type WebhookEndpoint,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO, formatDistanceToNow } from "date-fns";
import {
  Copy,
  Plus,
  Webhook as WebhookIcon,
  CheckCircle2,
  Pencil,
  Send,
  AlertTriangle,
  RefreshCcw,
  Trash2,
  Power,
  PowerOff,
  Eye,
  EyeOff,
  ListChecks,
} from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const STATUS_BADGE: Record<
  string,
  { label: string; className: string }
> = {
  success: {
    label: "Delivered",
    className: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  },
  pending: {
    label: "Pending",
    className: "bg-sky-500/10 text-sky-300 border-sky-500/30",
  },
  in_flight: {
    label: "Sending",
    className: "bg-sky-500/10 text-sky-300 border-sky-500/30",
  },
  failed: {
    label: "Retrying",
    className: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  },
  dead: {
    label: "Dead",
    className: "bg-destructive/10 text-destructive border-destructive/30",
  },
};

function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_BADGE[status] ?? {
    label: status,
    className: "bg-muted text-muted-foreground border-border",
  };
  return (
    <Badge variant="outline" className={meta.className}>
      {meta.label}
    </Badge>
  );
}

function EndpointStatus({ enabled, failures }: { enabled: boolean; failures: number }) {
  if (!enabled) {
    return (
      <Badge variant="outline" className="gap-1 border-muted-foreground/30 text-muted-foreground">
        <PowerOff className="h-3 w-3" />
        Disabled
      </Badge>
    );
  }
  if (failures > 0) {
    return (
      <Badge variant="outline" className="gap-1 border-amber-500/40 text-amber-400">
        <AlertTriangle className="h-3 w-3" />
        {failures} failing
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1 border-emerald-500/40 text-emerald-400">
      <CheckCircle2 className="h-3 w-3" />
      Healthy
    </Badge>
  );
}

export function Webhooks() {
  const { data: endpoints, isLoading } = useListWebhooks();
  const createMutation = useCreateWebhook();
  const updateMutation = useUpdateWebhook();
  const deleteMutation = useDeleteWebhook();
  const testMutation = useTestWebhook();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newUrl, setNewUrl] = useState("");
  const [newDescription, setNewDescription] = useState("");

  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [revealSecret, setRevealSecret] = useState(false);

  const [editingEndpoint, setEditingEndpoint] = useState<WebhookEndpoint | null>(null);
  const [editUrl, setEditUrl] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editEnabled, setEditEnabled] = useState(true);

  const [deleteId, setDeleteId] = useState<string | null>(null);

  const [deliveriesEndpointId, setDeliveriesEndpointId] = useState<string | null>(null);

  useEffect(() => {
    if (editingEndpoint) {
      setEditUrl(editingEndpoint.url);
      setEditDescription(editingEndpoint.description ?? "");
      setEditEnabled(editingEndpoint.enabled);
    }
  }, [editingEndpoint]);

  const resetCreateForm = () => {
    setNewUrl("");
    setNewDescription("");
  };

  const isValidUrl = (raw: string) => {
    if (!raw) return false;
    try {
      const u = new URL(raw);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  };

  const handleCreate = () => {
    if (!isValidUrl(newUrl)) {
      toast({
        title: "Invalid URL",
        description: "Enter a full http(s):// URL.",
        variant: "destructive",
      });
      return;
    }
    createMutation.mutate(
      {
        data: {
          url: newUrl.trim(),
          ...(newDescription.trim() ? { description: newDescription.trim() } : {}),
        },
      },
      {
        onSuccess: (data) => {
          setIsCreateOpen(false);
          resetCreateForm();
          setCreatedSecret(data.secret);
          setRevealSecret(false);
          queryClient.invalidateQueries({ queryKey: getListWebhooksQueryKey() });
          toast({
            title: "Webhook created",
            description: "Copy the signing secret now. It won't be shown again.",
          });
        },
        onError: (err: unknown) => {
          toast({
            title: "Error",
            description: err instanceof Error ? err.message : "Failed to create webhook",
            variant: "destructive",
          });
        },
      },
    );
  };

  const handleSaveEdit = () => {
    if (!editingEndpoint) return;
    if (!isValidUrl(editUrl)) {
      toast({
        title: "Invalid URL",
        description: "Enter a full http(s):// URL.",
        variant: "destructive",
      });
      return;
    }
    updateMutation.mutate(
      {
        id: editingEndpoint.id,
        data: {
          url: editUrl.trim(),
          description: editDescription.trim() || null,
          enabled: editEnabled,
        },
      },
      {
        onSuccess: () => {
          setEditingEndpoint(null);
          queryClient.invalidateQueries({ queryKey: getListWebhooksQueryKey() });
          toast({ title: "Endpoint updated" });
        },
        onError: (err: unknown) => {
          toast({
            title: "Error",
            description: err instanceof Error ? err.message : "Failed to update",
            variant: "destructive",
          });
        },
      },
    );
  };

  const handleToggle = (endpoint: WebhookEndpoint) => {
    updateMutation.mutate(
      { id: endpoint.id, data: { enabled: !endpoint.enabled } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListWebhooksQueryKey() });
          toast({
            title: endpoint.enabled ? "Endpoint disabled" : "Endpoint enabled",
          });
        },
      },
    );
  };

  const handleDelete = () => {
    if (!deleteId) return;
    deleteMutation.mutate(
      { id: deleteId },
      {
        onSuccess: () => {
          setDeleteId(null);
          queryClient.invalidateQueries({ queryKey: getListWebhooksQueryKey() });
          toast({ title: "Endpoint deleted" });
        },
      },
    );
  };

  const handleTest = (endpoint: WebhookEndpoint) => {
    testMutation.mutate(
      { id: endpoint.id },
      {
        onSuccess: () => {
          toast({
            title: "Test event enqueued",
            description: "Check the deliveries log in a few seconds.",
          });
        },
        onError: (err: unknown) => {
          toast({
            title: "Error",
            description: err instanceof Error ? err.message : "Failed to test",
            variant: "destructive",
          });
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Webhooks</h1>
          <p className="text-muted-foreground mt-1">
            Receive a signed POST every time an extraction completes, including
            after a human reviewer approves a queued result.
          </p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)} className="shrink-0">
          <Plus className="mr-2 h-4 w-4" /> Add endpoint
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Endpoints</CardTitle>
          <CardDescription>
            Each delivery is signed with HMAC-SHA256. One that fails is tried
            up to five more times, after 1 minute, 5 minutes, 30 minutes, 2
            hours and 12 hours.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : endpoints && endpoints.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Endpoint</TableHead>
                  <TableHead className="hidden md:table-cell">Events</TableHead>
                  <TableHead className="hidden sm:table-cell">Status</TableHead>
                  <TableHead className="hidden md:table-cell">Last delivered</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {endpoints.map((ep) => (
                  <TableRow key={ep.id}>
                    <TableCell className="max-w-[24rem]">
                      <div className="font-mono text-sm truncate max-w-[9rem] sm:max-w-[24rem]" title={ep.url}>
                        {ep.url}
                      </div>
                      {ep.description && (
                        <div className="text-xs text-muted-foreground truncate max-w-[9rem] sm:max-w-[24rem]">
                          {ep.description}
                        </div>
                      )}
                      <div className="mt-1 sm:hidden">
                        <EndpointStatus enabled={ep.enabled} failures={ep.consecutiveFailures} />
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {ep.eventTypes.map((t) => (
                          <Badge key={t} variant="secondary" className="font-mono text-xs">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <EndpointStatus enabled={ep.enabled} failures={ep.consecutiveFailures} />
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                      {ep.lastDeliveredAt
                        ? formatDistanceToNow(parseISO(ep.lastDeliveredAt), { addSuffix: true })
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="ml-auto flex w-[7.5rem] flex-wrap justify-end gap-1 sm:w-auto sm:flex-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeliveriesEndpointId(ep.id)}
                          aria-label="Deliveries"
                          title="Deliveries"
                        >
                          <ListChecks className="h-4 w-4 sm:hidden" />
                          <span className="hidden sm:inline">Deliveries</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleTest(ep)}
                          disabled={!ep.enabled || testMutation.isPending}
                          aria-label="Send a test event"
                          title="Send a test event"
                        >
                          <Send className="h-4 w-4 sm:mr-1" />
                          <span className="hidden sm:inline">Test</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleToggle(ep)}
                          title={ep.enabled ? "Disable" : "Enable"}
                        >
                          {ep.enabled ? (
                            <PowerOff className="h-4 w-4" />
                          ) : (
                            <Power className="h-4 w-4" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setEditingEndpoint(ep)}
                          title="Edit"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDeleteId(ep.id)}
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="text-center py-12 flex flex-col items-center">
              <WebhookIcon className="h-12 w-12 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium text-foreground">No webhook endpoints</h3>
              <p className="text-sm text-muted-foreground mt-1 mb-6 max-w-sm">
                Add an HTTPS endpoint to receive {`extraction.completed`} events.
                Especially useful when you've enabled human review on an API key.
              </p>
              <Button variant="outline" onClick={() => setIsCreateOpen(true)}>
                <Plus className="mr-2 h-4 w-4" /> Add your first endpoint
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create dialog */}
      <Dialog
        open={isCreateOpen}
        onOpenChange={(open) => {
          setIsCreateOpen(open);
          if (!open) resetCreateForm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add webhook endpoint</DialogTitle>
            <DialogDescription>
              The API will POST signed JSON payloads to this URL whenever a
              subscribed event fires.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Endpoint URL</label>
              <Input
                placeholder="https://your-app.example/hooks/pdf-to-json"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Description (optional)</label>
              <Input
                placeholder="Production billing pipeline"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                maxLength={200}
              />
            </div>
            <div className="rounded-md border border-border p-3 text-xs text-muted-foreground">
              Subscribes to <span className="font-mono text-foreground">extraction.completed</span>.
              You'll get a signing secret on the next screen. Save it
              somewhere safe; it's only shown once.
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create endpoint"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit dialog */}
      <Dialog
        open={!!editingEndpoint}
        onOpenChange={(open) => {
          if (!open) setEditingEndpoint(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit endpoint</DialogTitle>
            <DialogDescription>Adjust URL, description, or enable / disable delivery.</DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Endpoint URL</label>
              <Input value={editUrl} onChange={(e) => setEditUrl(e.target.value)} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Description</label>
              <Input
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                maxLength={200}
              />
            </div>
            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <div>
                <div className="text-sm font-medium">Enabled</div>
                <div className="text-xs text-muted-foreground">
                  Disabled endpoints won't receive events but stay in the list.
                </div>
              </div>
              <Switch checked={editEnabled} onCheckedChange={setEditEnabled} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditingEndpoint(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveEdit} disabled={updateMutation.isPending}>
              {updateMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Show created secret modal */}
      <Dialog
        open={createdSecret !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCreatedSecret(null);
            setRevealSecret(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your signing secret</DialogTitle>
            <DialogDescription>
              Copy this now. It cannot be shown again. Use it to
              verify the <span className="font-mono">X-PdfJson-Signature</span> header
              on every delivery.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-3">
              <code className="flex-1 break-all font-mono text-sm">
                {revealSecret ? createdSecret : "•".repeat(Math.min(createdSecret?.length ?? 32, 40))}
              </code>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setRevealSecret((v) => !v)}
                title={revealSecret ? "Hide" : "Reveal"}
              >
                {revealSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  if (createdSecret) {
                    navigator.clipboard.writeText(createdSecret);
                    toast({ title: "Copied" });
                  }
                }}
                title="Copy"
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100 flex gap-2 items-start">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>Treat this like a password. Anyone with it can forge events.</span>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => { setCreatedSecret(null); setRevealSecret(false); }}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <AlertDialog
        open={deleteId !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete endpoint?</AlertDialogTitle>
            <AlertDialogDescription>
              No new events will be delivered. In-flight retries are dropped.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Deliveries drawer */}
      <DeliveriesDrawer
        endpointId={deliveriesEndpointId}
        onClose={() => setDeliveriesEndpointId(null)}
      />
    </div>
  );
}

function DeliveriesDrawer({
  endpointId,
  onClose,
}: {
  endpointId: string | null;
  onClose: () => void;
}) {
  const { data, isLoading, refetch } = useListWebhookDeliveries(
    endpointId ?? "",
    undefined,
    {
      query: {
        queryKey: getListWebhookDeliveriesQueryKey(endpointId ?? ""),
        enabled: !!endpointId,
        // Worker ticks every 5s — refresh slightly faster while open.
        refetchInterval: endpointId ? 4_000 : false,
      },
    },
  );
  const replayMutation = useReplayWebhookDelivery();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [openBody, setOpenBody] = useState<string | null>(null);

  return (
    <Sheet
      open={endpointId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent side="right" className="w-full sm:max-w-2xl flex flex-col">
        <SheetHeader>
          <SheetTitle>Recent deliveries</SheetTitle>
          <SheetDescription>
            The last 50 tries, refreshed every 4 seconds. Replay sends a
            delivery again as if it were new.
          </SheetDescription>
        </SheetHeader>
        <div className="flex justify-end pb-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => refetch()}
            disabled={isLoading}
          >
            <RefreshCcw className="h-4 w-4 mr-1" /> Refresh
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {isLoading && !data ? (
            <div className="space-y-3 pt-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : data && data.length > 0 ? (
            <div className="divide-y divide-border">
              {data.map((d) => (
                <div key={d.id} className="py-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <StatusBadge status={d.status} />
                      <span className="font-mono text-xs text-muted-foreground truncate">
                        {d.eventType}
                      </span>
                      {d.lastResponseCode != null && (
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          HTTP {d.lastResponseCode}
                        </Badge>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={replayMutation.isPending}
                      onClick={() => {
                        if (!endpointId) return;
                        replayMutation.mutate(
                          { id: d.id },
                          {
                            onSuccess: () => {
                              queryClient.invalidateQueries({
                                queryKey: getListWebhookDeliveriesQueryKey(endpointId),
                              });
                              toast({ title: "Replay enqueued" });
                            },
                          },
                        );
                      }}
                    >
                      Replay
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>
                      Attempt <span className="text-foreground font-medium">{d.attempt}</span>
                    </span>
                    <span>
                      Created{" "}
                      <span className="text-foreground">
                        {format(parseISO(d.createdAt), "HH:mm:ss")}
                      </span>
                    </span>
                    {d.deliveredAt && (
                      <span>
                        Delivered{" "}
                        <span className="text-foreground">
                          {format(parseISO(d.deliveredAt), "HH:mm:ss")}
                        </span>
                      </span>
                    )}
                    {(d.status === "failed" || d.status === "pending") && (
                      <span>
                        Next try{" "}
                        <span className="text-foreground">
                          {formatDistanceToNow(parseISO(d.nextAttemptAt), { addSuffix: true })}
                        </span>
                      </span>
                    )}
                  </div>
                  {d.lastError && (
                    <div className="text-xs text-destructive font-mono break-all">
                      {d.lastError}
                    </div>
                  )}
                  {d.lastResponseBody && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenBody((curr) => (curr === d.id ? null : d.id))
                        }
                        className="text-xs text-primary hover:underline"
                      >
                        {openBody === d.id ? "Hide response" : "Show response"}
                      </button>
                      {openBody === d.id && (
                        <pre className="mt-1 max-h-40 overflow-auto rounded-md border border-border bg-muted/40 p-2 text-[11px] font-mono whitespace-pre-wrap break-all">
                          {d.lastResponseBody}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-12 text-sm text-muted-foreground">
              No deliveries yet. Try the <span className="font-medium text-foreground">Test</span> button on
              the endpoint to send a synthetic event.
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
