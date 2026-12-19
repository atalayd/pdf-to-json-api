import React from "react";
import {
  useGetAdminMe,
  getGetAdminMeQueryKey,
  useGetAdminStats,
  useListAdminUsers,
  useGetAdminUser,
  useAdjustAdminUserCredits,
  useSetAdminUserFreePeriod,
  useSetAdminUserFeatureFlag,
  useListAdminFeatureFlags,
  useListAdminPromoCodes,
  useCreateAdminPromoCode,
  useToggleAdminPromoCode,
  useDeleteAdminPromoCode,
  useListAdminAuditLog,
  getGetAdminStatsQueryKey,
  getListAdminUsersQueryKey,
  getGetAdminUserQueryKey,
  getListAdminPromoCodesQueryKey,
  getListAdminAuditLogQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { ShieldAlert, Users, Ticket, Activity, Gauge, Plus, Trash2, ToggleLeft, ToggleRight } from "lucide-react";
import { format, parseISO } from "date-fns";

const usd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((cents ?? 0) / 100);

export function Admin() {
  const meQuery = useGetAdminMe({
    query: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 60_000,
      queryKey: getGetAdminMeQueryKey(),
    },
  });

  if (meQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32" />
      </div>
    );
  }

  if (meQuery.isError || !meQuery.data?.isAdmin) {
    return (
      <Card>
        <CardHeader className="text-center">
          <div className="mx-auto rounded-full bg-destructive/10 p-3 mb-2 w-fit">
            <ShieldAlert className="h-6 w-6 text-destructive" />
          </div>
          <CardTitle>Admin access required</CardTitle>
          <CardDescription>You are signed in but not on the admin allowlist.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Admin</h1>
        <p className="text-sm text-muted-foreground">
          Signed in as <span className="font-mono">{meQuery.data.email ?? meQuery.data.userId}</span>
        </p>
      </div>

      <Tabs defaultValue="stats" className="min-w-0">
        <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <TabsList>
          <TabsTrigger value="stats"><Gauge className="h-4 w-4 mr-2" />Stats</TabsTrigger>
          <TabsTrigger value="users"><Users className="h-4 w-4 mr-2" />Users</TabsTrigger>
          <TabsTrigger value="promos"><Ticket className="h-4 w-4 mr-2" />Promo codes</TabsTrigger>
          <TabsTrigger value="audit"><Activity className="h-4 w-4 mr-2" />Audit log</TabsTrigger>
        </TabsList>
        </div>
        <TabsContent value="stats" className="mt-6"><StatsTab /></TabsContent>
        <TabsContent value="users" className="mt-6"><UsersTab /></TabsContent>
        <TabsContent value="promos" className="mt-6"><PromosTab /></TabsContent>
        <TabsContent value="audit" className="mt-6"><AuditTab /></TabsContent>
      </Tabs>
    </div>
  );
}

// ── Stats ──────────────────────────────────────────────────────────────
function StatsTab() {
  const { data, isLoading } = useGetAdminStats();
  if (isLoading || !data) {
    return <div className="grid grid-cols-2 md:grid-cols-3 gap-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  }
  const cards: Array<{ label: string; value: string }> = [
    { label: "Users", value: data.users.toLocaleString() },
    { label: "Extractions", value: data.extractions.toLocaleString() },
    { label: "Active API keys", value: data.apiKeys.toLocaleString() },
    { label: "Total billed", value: usd(data.totalSpendCents) },
    { label: "Users on free period", value: data.usersOnFreePeriod.toLocaleString() },
    { label: "Active promo codes", value: data.activePromoCodes.toLocaleString() },
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
      {cards.map((c) => (
        <Card key={c.label}>
          <CardHeader className="pb-2">
            <CardDescription>{c.label}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight">{c.value}</div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

// ── Users ──────────────────────────────────────────────────────────────
function UsersTab() {
  const [search, setSearch] = React.useState("");
  const [debounced, setDebounced] = React.useState("");
  const [openId, setOpenId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const { data, isLoading } = useListAdminUsers({
    search: debounced || undefined,
    limit: 100,
  });

  return (
    <div className="space-y-4">
      <Input
        placeholder="Search by email, name, or id…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="max-w-md"
      />
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>User</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead className="text-right">Extractions</TableHead>
                <TableHead className="text-right">Keys</TableHead>
                <TableHead>Free until</TableHead>
                <TableHead>Joined</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7}><Skeleton className="h-6" /></TableCell></TableRow>
              ) : !data || data.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No users.</TableCell></TableRow>
              ) : (
                data.map((u) => (
                  <TableRow
                    key={u.id}
                    className="cursor-pointer"
                    onClick={() => setOpenId(u.id)}
                  >
                    <TableCell className="font-medium">{u.email ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="text-xs text-muted-foreground font-mono">{u.id}</TableCell>
                    <TableCell className="text-right font-mono">{usd(u.creditCents)}</TableCell>
                    <TableCell className="text-right">{u.extractionCount}</TableCell>
                    <TableCell className="text-right">{u.apiKeyCount}</TableCell>
                    <TableCell>
                      {u.freeUntil ? (
                        <Badge variant="secondary">{format(parseISO(u.freeUntil), "PP")}</Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>{format(parseISO(u.createdAt), "PP")}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {openId && (
        <UserDetailDialog id={openId} onClose={() => setOpenId(null)} />
      )}
    </div>
  );
}

function UserDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: user, isLoading } = useGetAdminUser(id);
  const { data: flagDefs } = useListAdminFeatureFlags();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const adjustCredits = useAdjustAdminUserCredits();
  const setFreePeriod = useSetAdminUserFreePeriod();
  const setFlag = useSetAdminUserFeatureFlag();

  const [creditDollars, setCreditDollars] = React.useState("");
  const [creditReason, setCreditReason] = React.useState("");
  const [freeDays, setFreeDays] = React.useState("");

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: getGetAdminUserQueryKey(id) });
    queryClient.invalidateQueries({ queryKey: getListAdminUsersQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetAdminStatsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListAdminAuditLogQueryKey() });
  };

  const onAdjust = (sign: 1 | -1) => {
    const dollars = parseFloat(creditDollars);
    if (!Number.isFinite(dollars) || dollars <= 0) {
      toast({ title: "Enter a positive dollar amount", variant: "destructive" });
      return;
    }
    const cents = sign * Math.round(dollars * 100);
    adjustCredits.mutate(
      { id, data: { deltaCents: cents, reason: creditReason || null } },
      {
        onSuccess: () => {
          toast({ title: "Credits updated" });
          setCreditDollars("");
          setCreditReason("");
          refresh();
        },
        onError: (e: any) =>
          toast({ title: "Failed", description: String(e?.message ?? e), variant: "destructive" }),
      },
    );
  };

  const onSetFree = (days: number) => {
    setFreePeriod.mutate(
      { id, data: { days } },
      {
        onSuccess: () => {
          toast({ title: days === 0 ? "Free period cleared" : `Free period set: ${days} days` });
          setFreeDays("");
          refresh();
        },
        onError: (e: any) =>
          toast({ title: "Failed", description: String(e?.message ?? e), variant: "destructive" }),
      },
    );
  };

  const onToggleFlag = (flag: string, current: boolean, hasOverride: boolean) => {
    setFlag.mutate(
      { id, name: flag, data: { enabled: !current } },
      {
        onSuccess: () => {
          toast({ title: `${flag}: ${!current ? "enabled" : "disabled"}` });
          refresh();
        },
        onError: (e: any) =>
          toast({ title: "Failed", description: String(e?.message ?? e), variant: "destructive" }),
      },
    );
  };

  const onClearFlagOverride = (flag: string) => {
    setFlag.mutate(
      { id, name: flag, data: { enabled: null as any } },
      {
        onSuccess: () => {
          toast({ title: `${flag}: cleared override` });
          refresh();
        },
        onError: (e: any) =>
          toast({ title: "Failed", description: String(e?.message ?? e), variant: "destructive" }),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{user?.email ?? user?.id ?? "User"}</DialogTitle>
          <DialogDescription className="font-mono text-xs">{id}</DialogDescription>
        </DialogHeader>
        {isLoading || !user ? (
          <Skeleton className="h-64" />
        ) : (
          <div className="space-y-6">
            {/* Summary */}
            <div className="grid grid-cols-3 gap-3">
              <SummaryCell label="Balance" value={usd(user.creditCents)} />
              <SummaryCell label="Extractions" value={String(user.counts.extractions)} />
              <SummaryCell label="Total spent" value={usd(user.counts.spendCents)} />
            </div>

            {/* Credits */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Adjust credits</h3>
              <div className="flex gap-2">
                <Input
                  placeholder="Dollars (e.g. 5.00)"
                  value={creditDollars}
                  onChange={(e) => setCreditDollars(e.target.value)}
                  className="max-w-32"
                />
                <Input
                  placeholder="Reason (optional)"
                  value={creditReason}
                  onChange={(e) => setCreditReason(e.target.value)}
                />
                <Button onClick={() => onAdjust(1)} disabled={adjustCredits.isPending}>+ Add</Button>
                <Button variant="outline" onClick={() => onAdjust(-1)} disabled={adjustCredits.isPending}>− Deduct</Button>
              </div>
            </section>

            {/* Free period */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Free period (skips metering)</h3>
              <p className="text-xs text-muted-foreground">
                Currently:{" "}
                {user.freeUntil ? (
                  <span className="font-mono">until {format(parseISO(user.freeUntil), "PPp")}</span>
                ) : (
                  <span className="text-muted-foreground">none</span>
                )}
              </p>
              <div className="flex gap-2 flex-wrap">
                {[7, 30, 90].map((d) => (
                  <Button key={d} size="sm" variant="outline" onClick={() => onSetFree(d)}>
                    Grant {d} days
                  </Button>
                ))}
                <Input
                  placeholder="Custom days"
                  value={freeDays}
                  onChange={(e) => setFreeDays(e.target.value)}
                  className="max-w-32"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const d = parseInt(freeDays, 10);
                    if (Number.isFinite(d) && d > 0) onSetFree(d);
                  }}
                >
                  Apply
                </Button>
                {user.freeUntil && (
                  <Button size="sm" variant="ghost" onClick={() => onSetFree(0)}>
                    Clear
                  </Button>
                )}
              </div>
            </section>

            {/* Feature flags */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Feature flags</h3>
              <div className="space-y-2">
                {(flagDefs ?? []).map((def) => {
                  const current = user.flags[def.name] ?? def.defaultEnabled;
                  const isOverride = current !== def.defaultEnabled;
                  return (
                    <div
                      key={def.name}
                      className="flex items-start justify-between gap-3 rounded-md border p-3"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-sm flex items-center gap-2">
                          <span className="font-mono">{def.name}</span>
                          {isOverride && <Badge variant="secondary" className="text-xs">override</Badge>}
                        </div>
                        <div className="text-xs text-muted-foreground">{def.description}</div>
                        <div className="text-xs text-muted-foreground mt-1">
                          Default: {def.defaultEnabled ? "on" : "off"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Switch
                          checked={current}
                          onCheckedChange={() => onToggleFlag(def.name, current, isOverride)}
                          disabled={setFlag.isPending}
                        />
                        {isOverride && (
                          <Button size="sm" variant="ghost" onClick={() => onClearFlagOverride(def.name)}>
                            reset
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}

// ── Promo codes ────────────────────────────────────────────────────────
function PromosTab() {
  const { data, isLoading } = useListAdminPromoCodes();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const create = useCreateAdminPromoCode();
  const toggle = useToggleAdminPromoCode();
  const del = useDeleteAdminPromoCode();
  const [createOpen, setCreateOpen] = React.useState(false);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: getListAdminPromoCodesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetAdminStatsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListAdminAuditLogQueryKey() });
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4 mr-2" />New promo code
        </Button>
      </div>
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead className="text-right">Uses</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>Active</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7}><Skeleton className="h-6" /></TableCell></TableRow>
              ) : !data || data.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No codes yet.</TableCell></TableRow>
              ) : (
                data.map((p) => (
                  <TableRow key={p.code}>
                    <TableCell className="font-mono font-semibold">{p.code}</TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        {p.kind === "credit" ? "credit" : "free days"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {p.kind === "credit" ? usd(p.value) : `${p.value}d`}
                    </TableCell>
                    <TableCell className="text-right">
                      {p.redemptionsCount}{p.maxRedemptions != null ? ` / ${p.maxRedemptions}` : ""}
                    </TableCell>
                    <TableCell>
                      {p.expiresAt ? format(parseISO(p.expiresAt), "PP") : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={p.active}
                        onCheckedChange={(v) =>
                          toggle.mutate(
                            { code: p.code, data: { active: v } },
                            { onSuccess: refresh },
                          )
                        }
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          if (confirm(`Delete code ${p.code}? This cannot be undone.`)) {
                            del.mutate(
                              { code: p.code },
                              {
                                onSuccess: () => {
                                  toast({ title: "Code deleted" });
                                  refresh();
                                },
                              },
                            );
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <PromoCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => {
          setCreateOpen(false);
          refresh();
        }}
      />
    </div>
  );
}

function PromoCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: () => void;
}) {
  const create = useCreateAdminPromoCode();
  const { toast } = useToast();
  const [code, setCode] = React.useState("");
  const [kind, setKind] = React.useState<"credit" | "free_days">("credit");
  const [valueStr, setValueStr] = React.useState("");
  const [maxStr, setMaxStr] = React.useState("");
  const [expiresAt, setExpiresAt] = React.useState("");
  const [description, setDescription] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setCode("");
      setKind("credit");
      setValueStr("");
      setMaxStr("");
      setExpiresAt("");
      setDescription("");
    }
  }, [open]);

  const submit = () => {
    let value: number;
    if (kind === "credit") {
      const dollars = parseFloat(valueStr);
      if (!Number.isFinite(dollars) || dollars <= 0) {
        toast({ title: "Enter a positive dollar amount", variant: "destructive" });
        return;
      }
      value = Math.round(dollars * 100);
    } else {
      const days = parseInt(valueStr, 10);
      if (!Number.isFinite(days) || days <= 0) {
        toast({ title: "Enter a positive number of days", variant: "destructive" });
        return;
      }
      value = days;
    }
    const max = maxStr.trim() === "" ? null : parseInt(maxStr, 10);
    if (max !== null && (!Number.isFinite(max) || max <= 0)) {
      toast({ title: "Max redemptions must be a positive integer", variant: "destructive" });
      return;
    }
    let expiry: string | null = null;
    if (expiresAt) {
      const d = new Date(expiresAt);
      if (Number.isNaN(d.getTime())) {
        toast({ title: "Invalid expiry date", variant: "destructive" });
        return;
      }
      expiry = d.toISOString();
    }
    create.mutate(
      {
        data: {
          code: code || null,
          kind,
          value,
          maxRedemptions: max,
          expiresAt: expiry,
          description: description || null,
        },
      },
      {
        onSuccess: () => {
          toast({ title: "Promo code created" });
          onCreated();
        },
        onError: (e: any) =>
          toast({ title: "Failed to create", description: String(e?.message ?? e), variant: "destructive" }),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New promo code</DialogTitle>
          <DialogDescription>
            Codes can grant a one-time credit top-up or a free billing period.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Code (optional, generated if blank)</Label>
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="LAUNCH50" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Kind</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as "credit" | "free_days")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="credit">Credit grant ($)</SelectItem>
                  <SelectItem value="free_days">Free period (days)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{kind === "credit" ? "Amount in dollars" : "Days of free billing"}</Label>
              <Input value={valueStr} onChange={(e) => setValueStr(e.target.value)} placeholder={kind === "credit" ? "10.00" : "30"} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Max redemptions (blank = unlimited)</Label>
              <Input value={maxStr} onChange={(e) => setMaxStr(e.target.value)} placeholder="100" />
            </div>
            <div>
              <Label>Expires at (optional)</Label>
              <Input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Description (optional)</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={create.isPending}>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Audit log ──────────────────────────────────────────────────────────
function AuditTab() {
  const { data, isLoading } = useListAdminAuditLog({ limit: 200 });
  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Payload</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={5}><Skeleton className="h-6" /></TableCell></TableRow>
            ) : !data || data.length === 0 ? (
              <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-8">No actions logged yet.</TableCell></TableRow>
            ) : (
              data.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="text-xs whitespace-nowrap">
                    {format(parseISO(row.createdAt), "PPp")}
                  </TableCell>
                  <TableCell className="text-xs">{row.actorEmail ?? row.actorUserId}</TableCell>
                  <TableCell className="font-mono text-xs">{row.action}</TableCell>
                  <TableCell className="text-xs">
                    {row.targetType ? `${row.targetType}:${row.targetId ?? ""}` : "—"}
                  </TableCell>
                  <TableCell className="text-xs font-mono max-w-md truncate">
                    {row.payload ? JSON.stringify(row.payload) : ""}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
