import React, { useEffect, useState } from "react";
import {
  useListApiKeys,
  useCreateApiKey,
  useRevokeApiKey,
  useUpdateApiKey,
  getListApiKeysQueryKey,
  type ApiKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import {
  Copy,
  Plus,
  KeyRound,
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Gauge,
  Users,
} from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const DEFAULT_RATE = 60;

export function Keys() {
  const { data: keys, isLoading } = useListApiKeys();
  const createKeyMutation = useCreateApiKey();
  const revokeKeyMutation = useRevokeApiKey();
  const updateKeyMutation = useUpdateApiKey();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyRate, setNewKeyRate] = useState<string>(String(DEFAULT_RATE));
  const [newKeyCap, setNewKeyCap] = useState<string>("");

  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [isSecretModalOpen, setIsSecretModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const [revokeKeyId, setRevokeKeyId] = useState<string | null>(null);

  const [editingKey, setEditingKey] = useState<ApiKey | null>(null);
  const [editRate, setEditRate] = useState<string>("");
  const [editCap, setEditCap] = useState<string>("");
  const [editReviewRouting, setEditReviewRouting] = useState<boolean>(false);
  const [editPremium, setEditPremium] = useState<string>("5");

  useEffect(() => {
    if (editingKey) {
      setEditRate(String(editingKey.rateLimitPerMin ?? DEFAULT_RATE));
      setEditCap(
        editingKey.monthlyCap != null ? String(editingKey.monthlyCap) : "",
      );
      setEditReviewRouting(editingKey.reviewRoutingEnabled ?? false);
      setEditPremium(String(editingKey.reviewPremiumMultiplier ?? 5));
    }
  }, [editingKey]);

  const resetCreateForm = () => {
    setNewKeyName("");
    setNewKeyRate(String(DEFAULT_RATE));
    setNewKeyCap("");
  };

  const parsePositiveInt = (raw: string): number | "invalid" | "empty" => {
    const trimmed = raw.trim();
    if (!trimmed) return "empty";
    const n = Number(trimmed);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) return "invalid";
    return n;
  };

  const handleCreate = () => {
    if (!newKeyName.trim()) return;

    const rateParsed = parsePositiveInt(newKeyRate);
    if (rateParsed === "invalid") {
      toast({
        title: "Invalid rate limit",
        description: "Rate limit must be a positive whole number.",
        variant: "destructive",
      });
      return;
    }

    const capParsed = parsePositiveInt(newKeyCap);
    if (capParsed === "invalid") {
      toast({
        title: "Invalid monthly cap",
        description: "Leave blank for no cap, or enter a positive whole number.",
        variant: "destructive",
      });
      return;
    }

    const body: { name: string; rateLimitPerMin?: number; monthlyCap?: number | null } = {
      name: newKeyName.trim(),
    };
    if (rateParsed !== "empty") body.rateLimitPerMin = rateParsed;
    if (capParsed !== "empty") body.monthlyCap = capParsed;

    createKeyMutation.mutate(
      { data: body },
      {
        onSuccess: (data) => {
          setIsCreateOpen(false);
          resetCreateForm();
          setCreatedSecret(data.secret);
          setIsSecretModalOpen(true);
          queryClient.invalidateQueries({ queryKey: getListApiKeysQueryKey() });
          toast({ title: "Key created" });
        },
        onError: (err: unknown) => {
          const message = err instanceof Error ? err.message : "Failed to create key";
          toast({ title: "Error", description: message, variant: "destructive" });
        },
      },
    );
  };

  const handleCopySecret = () => {
    if (createdSecret) {
      navigator.clipboard.writeText(createdSecret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({ title: "Copied", description: "The key is on your clipboard." });
    }
  };

  const handleCloseSecretModal = () => {
    setIsSecretModalOpen(false);
    setCreatedSecret(null);
    setCopied(false);
  };

  const handleRevoke = () => {
    if (!revokeKeyId) return;

    revokeKeyMutation.mutate(
      { id: revokeKeyId },
      {
        onSuccess: () => {
          setRevokeKeyId(null);
          queryClient.invalidateQueries({ queryKey: getListApiKeysQueryKey() });
          toast({ title: "Key revoked", description: "Requests with this key now get a 401." });
        },
        onError: (err: unknown) => {
          const message = err instanceof Error ? err.message : "Failed to revoke key";
          toast({ title: "Error", description: message, variant: "destructive" });
        },
      },
    );
  };

  const handleSaveEdit = () => {
    if (!editingKey) return;

    const rateParsed = parsePositiveInt(editRate);
    if (rateParsed === "invalid" || rateParsed === "empty") {
      toast({
        title: "Invalid rate limit",
        description: "Rate limit must be a positive whole number.",
        variant: "destructive",
      });
      return;
    }
    const capParsed = parsePositiveInt(editCap);
    if (capParsed === "invalid") {
      toast({
        title: "Invalid monthly cap",
        description: "Leave blank for no cap, or enter a positive whole number.",
        variant: "destructive",
      });
      return;
    }

    const premiumParsed = parsePositiveInt(editPremium);
    if (
      premiumParsed === "invalid" ||
      premiumParsed === "empty" ||
      premiumParsed > 100
    ) {
      toast({
        title: "Invalid review premium",
        description: "Multiplier must be a whole number between 1 and 100.",
        variant: "destructive",
      });
      return;
    }

    const body: {
      rateLimitPerMin?: number;
      monthlyCap?: number | null;
      reviewRoutingEnabled?: boolean;
      reviewPremiumMultiplier?: number;
    } = {
      rateLimitPerMin: rateParsed,
      monthlyCap: capParsed === "empty" ? null : capParsed,
      reviewRoutingEnabled: editReviewRouting,
      reviewPremiumMultiplier: premiumParsed,
    };

    updateKeyMutation.mutate(
      { id: editingKey.id, data: body },
      {
        onSuccess: () => {
          setEditingKey(null);
          queryClient.invalidateQueries({ queryKey: getListApiKeysQueryKey() });
          toast({ title: "Limits updated", description: "API key limits saved." });
        },
        onError: (err: unknown) => {
          const message = err instanceof Error ? err.message : "Failed to update key";
          toast({ title: "Error", description: message, variant: "destructive" });
        },
      },
    );
  };

  const activeKeys = keys?.filter((k) => !k.revokedAt) || [];
  const revokedKeys = keys?.filter((k) => k.revokedAt) || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">API Keys</h1>
          <p className="text-muted-foreground mt-1">Manage keys used to authenticate API requests.</p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)} className="shrink-0">
          <Plus className="mr-2 h-4 w-4" /> Create new key
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Active Keys</CardTitle>
          <CardDescription>
            Each key has its own rate limit and optional monthly cap. The API returns
            HTTP 429 with a <code>Retry-After</code> header when either is exceeded.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : activeKeys.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden sm:table-cell">Key Prefix</TableHead>
                  <TableHead className="hidden md:table-cell">Rate limit</TableHead>
                  <TableHead className="hidden md:table-cell">Monthly cap</TableHead>
                  <TableHead className="hidden sm:table-cell">Human review</TableHead>
                  <TableHead className="hidden lg:table-cell">Last Used</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activeKeys.map((key) => {
                  const cap = key.monthlyCap;
                  const used = key.monthlyUsage ?? 0;
                  const capExhausted = cap != null && used >= cap;
                  return (
                    <TableRow key={key.id}>
                      <TableCell className="font-medium">
                        {key.name}
                        <div className="font-mono text-xs font-normal text-muted-foreground sm:hidden">
                          {key.prefix}...{key.lastFour}
                        </div>
                        <div className="text-xs font-normal text-muted-foreground sm:hidden">
                          {key.reviewRoutingEnabled
                            ? `Human review on, ${key.reviewPremiumMultiplier ?? 5}× premium`
                            : "Human review off"}
                        </div>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell font-mono text-muted-foreground">
                        {key.prefix}...{key.lastFour}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <span className="inline-flex items-center gap-1.5 text-sm">
                          <Gauge className="h-3.5 w-3.5 text-muted-foreground" />
                          {key.rateLimitPerMin}/min
                        </span>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        {cap == null ? (
                          <span className="text-muted-foreground text-sm">No cap</span>
                        ) : (
                          <span
                            className={
                              capExhausted
                                ? "text-destructive text-sm font-medium"
                                : "text-sm"
                            }
                          >
                            {used.toLocaleString()} / {cap.toLocaleString()}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        {key.reviewRoutingEnabled ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Badge
                                variant="outline"
                                className="gap-1 border-primary/40 text-primary"
                              >
                                <Users className="h-3 w-3" />
                                {key.reviewPremiumMultiplier ?? 5}× premium
                              </Badge>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs">
                              Failed extractions on this key wait for a person
                              to correct them. The key is charged{" "}
                              {key.reviewPremiumMultiplier ?? 5}× the normal cost
                              when a reviewer approves one, and nothing if it is
                              rejected.
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          <span className="text-muted-foreground text-sm">
                            Off
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        {key.lastUsedAt
                          ? format(parseISO(key.lastUsedAt), "MMM d, yyyy")
                          : "Never"}
                      </TableCell>
                      <TableCell>
                        {/* A flex row keeps both buttons on one line and on
                            the same centre line, however tall the row gets. */}
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingKey(key)}
                            aria-label="Edit limits"
                            title="Edit limits"
                          >
                            <Pencil className="h-4 w-4 sm:mr-1" />
                            <span className="hidden sm:inline">Edit limits</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => setRevokeKeyId(key.id)}
                          >
                            Revoke
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="text-center py-12 flex flex-col items-center">
              <KeyRound className="h-12 w-12 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium text-foreground">No active API keys</h3>
              <p className="text-sm text-muted-foreground mt-1 mb-6 max-w-sm">
                Create a key to call the API from curl or your own code.
              </p>
              <Button onClick={() => setIsCreateOpen(true)} variant="outline">
                Create your first key
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {revokedKeys.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-muted-foreground">Revoked keys</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden sm:table-cell">Key Prefix</TableHead>
                  <TableHead>Revoked</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {revokedKeys.map((key) => (
                  <TableRow key={key.id} className="opacity-50">
                    <TableCell className="wrap-anywhere">
                      {key.name}
                      <div className="font-mono text-xs text-muted-foreground sm:hidden">
                        {key.prefix}...{key.lastFour}
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell font-mono">
                      {key.prefix}...{key.lastFour}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {key.revokedAt ? format(parseISO(key.revokedAt), "MMM d, yyyy") : ""}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Create Key Dialog */}
      <Dialog
        open={isCreateOpen}
        onOpenChange={(open) => {
          setIsCreateOpen(open);
          if (!open) resetCreateForm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create an API key</DialogTitle>
            <DialogDescription>
              Name the key after the app or script that will use it.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div className="space-y-2">
              <label htmlFor="name" className="text-sm font-medium">
                Key name
              </label>
              <Input
                id="name"
                placeholder="e.g. invoice importer"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                maxLength={80}
                autoFocus
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <label htmlFor="rate" className="text-sm font-medium">
                  Rate limit (req/min)
                </label>
                <Input
                  id="rate"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={10000}
                  value={newKeyRate}
                  onChange={(e) => setNewKeyRate(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">Default 60.</p>
              </div>
              <div className="space-y-2">
                <label htmlFor="cap" className="text-sm font-medium">
                  Monthly cap
                </label>
                <Input
                  id="cap"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="No cap"
                  value={newKeyCap}
                  onChange={(e) => setNewKeyCap(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Optional. Leave blank for no cap.
                </p>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setIsCreateOpen(false);
                resetCreateForm();
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              disabled={!newKeyName.trim() || createKeyMutation.isPending}
            >
              {createKeyMutation.isPending ? "Creating..." : "Create key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Limits Dialog */}
      <Dialog
        open={!!editingKey}
        onOpenChange={(open) => {
          if (!open) setEditingKey(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit limits</DialogTitle>
            <DialogDescription>
              Adjust per-minute rate limit and monthly extraction cap for{" "}
              <span className="font-medium text-foreground">{editingKey?.name}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div className="space-y-2">
              <label htmlFor="edit-rate" className="text-sm font-medium">
                Rate limit (req/min)
              </label>
              <Input
                id="edit-rate"
                type="number"
                inputMode="numeric"
                min={1}
                max={10000}
                value={editRate}
                onChange={(e) => setEditRate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="edit-cap" className="text-sm font-medium">
                Monthly cap
              </label>
              <Input
                id="edit-cap"
                type="number"
                inputMode="numeric"
                min={1}
                placeholder="No cap"
                value={editCap}
                onChange={(e) => setEditCap(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Leave blank to remove the cap. Currently used this month:{" "}
                {(editingKey?.monthlyUsage ?? 0).toLocaleString()}.
              </p>
            </div>
            <div className="rounded-md border border-border p-3 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="edit-review-routing"
                    className="text-sm font-medium flex items-center gap-2"
                  >
                    <Users className="h-4 w-4 text-primary" />
                    Route validation failures to human review
                  </label>
                  <p className="text-xs text-muted-foreground max-w-sm">
                    When the model's answer still fails your JSON Schema after
                    the retry, queue it for a person instead of returning the
                    mismatch. Nothing is charged while it waits. When a reviewer
                    approves a correction, this key pays a multiple of the
                    normal cost, 5× unless you change it. Playground runs never
                    pay it.
                  </p>
                </div>
                <Switch
                  id="edit-review-routing"
                  checked={editReviewRouting}
                  onCheckedChange={setEditReviewRouting}
                />
              </div>
              {editReviewRouting && (
                <div className="space-y-2">
                  <label
                    htmlFor="edit-review-premium"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Premium multiplier on approval
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="edit-review-premium"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={100}
                      value={editPremium}
                      onChange={(e) => setEditPremium(e.target.value)}
                      className="w-24"
                    />
                    <span className="text-xs text-muted-foreground">
                      × the original cost (default 5×)
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditingKey(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveEdit} disabled={updateKeyMutation.isPending}>
              {updateKeyMutation.isPending ? "Saving..." : "Save limits"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Show Secret Modal */}
      <Dialog open={isSecretModalOpen} onOpenChange={handleCloseSecretModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
              Key created
            </DialogTitle>
            <DialogDescription>
              Copy it now. Only a hash is stored, so{" "}
              <strong className="text-foreground">this is the only time you will see it</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 bg-muted rounded-md border border-border mt-2">
            <div className="flex items-center justify-between gap-2">
              <code className="text-sm font-mono break-all text-foreground">{createdSecret}</code>
              <Button
                size="icon"
                variant="ghost"
                onClick={handleCopySecret}
                className="shrink-0 h-8 w-8"
              >
                {copied ? (
                  <CheckCircle2 className="h-4 w-4 text-green-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>

          <div className="bg-amber-500/10 border border-amber-500/20 rounded p-3 flex gap-3 text-amber-600 dark:text-amber-400 mt-2">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <p className="text-sm">
              Keep it out of git and out of browser code. Put it in an environment variable on your server.
            </p>
          </div>

          <DialogFooter className="mt-4">
            <Button onClick={handleCloseSecretModal} className="w-full">
              Done, I copied it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revoke Confirm */}
      <AlertDialog open={!!revokeKeyId} onOpenChange={(open) => !open && setRevokeKeyId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke API key?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. Anything still using this key will get a 401 from the next
              request on.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRevoke}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {revokeKeyMutation.isPending ? "Revoking..." : "Revoke key"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
