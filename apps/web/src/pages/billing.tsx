import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetMe,
  useGetRuntimeConfig,
  useListBillingProducts,
  useCreateBillingCheckout,
  useCreateBillingPortal,
  useGetUsageSummary,
  useFinalizeBillingCheckout,
  useUpdateAutoTopup,
  useTriggerAutoTopupCharge,
  useListNotifications,
  useRedeemPromo,
  getGetMeQueryKey,
  getListNotificationsQueryKey,
  type Notification as NotificationItem,
} from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Check, CreditCard, Settings, ExternalLink, Zap, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format, parseISO } from "date-fns";

const NO_PACK_VALUE = "__none";

export function Billing() {
  const { data: me, isLoading: loadingMe } = useGetMe();
  const { data: products, isLoading: loadingProducts } = useListBillingProducts();
  const { data: usage, isLoading: loadingUsage } = useGetUsageSummary();
  const { data: notifications } = useListNotifications();
  const { data: config } = useGetRuntimeConfig();
  const billing = config?.billing === true;
  const { toast } = useToast();

  const checkoutMutation = useCreateBillingCheckout();
  const portalMutation = useCreateBillingPortal();
  const finalizeMutation = useFinalizeBillingCheckout();
  const updateAutoTopupMutation = useUpdateAutoTopup();
  const triggerAutoTopupMutation = useTriggerAutoTopupCharge();
  const queryClient = useQueryClient();

  // Local form state for auto-topup. Stays in sync with server response.
  const [autoEnabled, setAutoEnabled] = React.useState(false);
  const [thresholdDollars, setThresholdDollars] = React.useState("5.00");
  const [packPriceId, setPackPriceId] = React.useState<string>(NO_PACK_VALUE);
  const [autoFormDirty, setAutoFormDirty] = React.useState(false);

  React.useEffect(() => {
    if (!me || autoFormDirty) return;
    setAutoEnabled(me.autoTopupEnabled);
    setThresholdDollars(((me.lowCreditThresholdCents ?? 500) / 100).toFixed(2));
    setPackPriceId(me.autoTopupPackPriceId || NO_PACK_VALUE);
  }, [me, autoFormDirty]);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("session_id");
    const status = params.get("status");
    if (status === "success" && sessionId) {
      finalizeMutation.mutate(
        { data: { sessionId } },
        {
          onSuccess: (data) => {
            if (data.credited) {
              toast({
                title: "Credits added",
                description: `Added $${(data.creditCents / 100).toFixed(2)} to your balance.`,
              });
            }
            queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
            const url = new URL(window.location.href);
            url.searchParams.delete("session_id");
            url.searchParams.delete("status");
            window.history.replaceState({}, "", url.toString());
          },
          onError: (err: unknown) => {
            const message = err instanceof Error ? err.message : "Please refresh in a moment.";
            toast({
              title: "Could not verify payment",
              description: message,
              variant: "destructive",
            });
          },
        },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleBuy = (priceId: string) => {
    checkoutMutation.mutate(
      { data: { priceId } },
      {
        onSuccess: (data) => {
          if (data.url) {
            window.location.href = data.url;
          }
        },
        onError: (err: unknown) => {
          const message = err instanceof Error ? err.message : "Failed to initiate checkout";
          toast({ title: "Checkout Error", description: message, variant: "destructive" });
        }
      }
    );
  };

  const handleManageBilling = () => {
    portalMutation.mutate(undefined, {
      onSuccess: (data) => {
        if (data.url) {
          window.location.href = data.url;
        }
      },
      onError: (err: unknown) => {
        const message = err instanceof Error ? err.message : "Failed to open billing portal";
        toast({ title: "Portal Error", description: message, variant: "destructive" });
      }
    });
  };

  const formatCurrency = (cents: number) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(cents / 100);
  };

  const handleSaveAutoTopup = () => {
    const dollars = parseFloat(thresholdDollars);
    if (Number.isNaN(dollars) || dollars < 0) {
      toast({
        title: "Invalid threshold",
        description: "Enter a non-negative dollar amount.",
        variant: "destructive",
      });
      return;
    }
    const cents = Math.round(dollars * 100);
    updateAutoTopupMutation.mutate(
      {
        data: {
          autoTopupEnabled: autoEnabled,
          lowCreditThresholdCents: cents,
          autoTopupPackPriceId:
            packPriceId === NO_PACK_VALUE ? null : packPriceId,
        },
      },
      {
        onSuccess: () => {
          setAutoFormDirty(false);
          queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
          toast({
            title: "Auto-topup settings saved",
            description: autoEnabled
              ? "We'll top you up automatically when your balance drops below the threshold."
              : "Auto-topup is off. We'll still warn you when credits run low.",
          });
        },
        onError: (err: unknown) => {
          const message =
            err instanceof Error ? err.message : "Could not save auto-topup settings.";
          toast({
            title: "Could not save",
            description: message,
            variant: "destructive",
          });
        },
      },
    );
  };

  const handleTestAutoTopup = () => {
    triggerAutoTopupMutation.mutate(undefined, {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListNotificationsQueryKey() });
        if (data.attempted && data.succeeded) {
          toast({
            title: "Auto-topup successful",
            description: `Added ${formatCurrency(data.creditCents ?? 0)} in credits.`,
          });
        } else if (data.attempted) {
          toast({
            title: "Auto-topup attempt failed",
            description: data.reason ?? "See notifications for details.",
            variant: "destructive",
          });
        } else {
          toast({
            title: "Auto-topup not triggered",
            description:
              data.reason === "above-threshold"
                ? "Balance is above the threshold."
                : data.reason === "no-payment-method"
                  ? "Buy a credit pack first to save a payment method."
                  : data.reason === "disabled"
                    ? "Auto-topup is disabled."
                    : data.reason ?? "Preconditions not met.",
          });
        }
      },
      onError: (err: unknown) => {
        const message =
          err instanceof Error ? err.message : "Could not run the test charge.";
        toast({ title: "Error", description: message, variant: "destructive" });
      },
    });
  };

  const autoTopupNotifications = (notifications ?? []).filter((n) =>
    n.kind.startsWith("auto_topup"),
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Billing</h1>
        <p className="text-muted-foreground mt-1">Credit balance, top-ups and payment history.</p>
      </div>

      {config && !config.billing && (
        <div className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm" data-testid="billing-off">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div>
            <p className="font-medium text-foreground">Billing is off</p>
            <p className="mt-1 text-muted-foreground">
              This instance has no Stripe key, so nothing is charged and the account starts with $50.00 of
              credit. To sell credit packs, set STRIPE_SECRET_KEY and run{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">pnpm --filter @workspace/api-server run seed:stripe</code>.
            </p>
          </div>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        <Card className="bg-primary/5 border-primary/20">
          <CardHeader>
            <CardTitle>Current balance</CardTitle>
            <CardDescription>Credit available for extractions</CardDescription>
          </CardHeader>
          <CardContent>
            {loadingMe ? (
              <Skeleton className="h-12 w-32" />
            ) : (
              <div className="text-5xl font-bold tracking-tight text-primary">
                {formatCurrency(me?.creditCents || 0)}
              </div>
            )}
          </CardContent>
          <CardFooter className="flex justify-between items-center border-t border-primary/10 pt-4">
            <span className="text-sm text-muted-foreground">Each extraction is charged by the tokens it used. Review items cost nothing until approved.</span>
          </CardFooter>
        </Card>

        {billing && (
        <Card>
          <CardHeader>
            <CardTitle>Billing Profile</CardTitle>
            <CardDescription>Manage payment methods and invoices via Stripe</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex justify-between items-center p-4 bg-muted rounded-lg">
              <div>
                <p className="font-medium">30-day Spend</p>
                <p className="text-2xl font-bold mt-1">
                  {loadingUsage ? <Skeleton className="h-8 w-24" /> : formatCurrency(usage?.totalSpendCents || 0)}
                </p>
              </div>
            </div>
          </CardContent>
          <CardFooter>
            <Button 
              variant="outline" 
              className="w-full" 
              onClick={handleManageBilling}
              disabled={portalMutation.isPending || !me?.stripeCustomerId}
            >
              <Settings className="mr-2 h-4 w-4" />
              {portalMutation.isPending ? "Opening..." : "Manage in Stripe"}
              <ExternalLink className="ml-2 h-3 w-3 opacity-50" />
            </Button>
          </CardFooter>
        </Card>
        )}
      </div>

      {billing && (
      <>
      <Card id="auto-topup" data-testid="auto-topup-card">
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5 text-primary" />
                Auto-topup
              </CardTitle>
              <CardDescription>
                Stay in production: get a low-credit warning, and optionally let us
                charge your card automatically when you run low.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Switch
                data-testid="auto-topup-switch"
                checked={autoEnabled}
                onCheckedChange={(v) => {
                  setAutoEnabled(v);
                  setAutoFormDirty(true);
                }}
                disabled={!me?.hasPaymentMethod && !autoEnabled}
              />
              <span className="text-sm text-muted-foreground">
                {autoEnabled ? "Enabled" : "Off"}
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {!me?.hasPaymentMethod && (
            <div className="flex items-start gap-3 p-3 rounded-md border border-amber-500/30 bg-amber-500/5 text-sm text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-400 mt-0.5 shrink-0" />
              <span>
                No saved card on file. Buy any credit pack below first. Your
                card is saved for off-session charges, then you can enable
                auto-topup.
              </span>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="threshold">Warn me below ($)</Label>
              <Input
                id="threshold"
                data-testid="threshold-input"
                type="number"
                inputMode="decimal"
                step="0.50"
                min="0"
                value={thresholdDollars}
                onChange={(e) => {
                  setThresholdDollars(e.target.value);
                  setAutoFormDirty(true);
                }}
              />
              <p className="text-xs text-muted-foreground">
                Default $5.00. Used for the low-credit banner and the
                auto-topup trigger.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="pack">Auto-topup pack</Label>
              <Select
                value={packPriceId}
                onValueChange={(v) => {
                  setPackPriceId(v);
                  setAutoFormDirty(true);
                }}
              >
                <SelectTrigger id="pack" data-testid="pack-select">
                  <SelectValue placeholder="Choose a credit pack" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PACK_VALUE}>No pack selected</SelectItem>
                  {(products ?? []).map((p) => (
                    <SelectItem key={p.priceId} value={p.priceId}>
                      {p.name}: {formatCurrency(p.unitAmountCents)} for{" "}
                      {formatCurrency(p.creditCents)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Charged off-session when your balance drops below the threshold.
              </p>
            </div>
          </div>
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2 justify-end border-t pt-4">
          <Button
            variant="ghost"
            onClick={handleTestAutoTopup}
            disabled={
              triggerAutoTopupMutation.isPending ||
              !me?.autoTopupEnabled ||
              !me?.hasPaymentMethod ||
              !me?.autoTopupPackPriceId
            }
          >
            {triggerAutoTopupMutation.isPending ? "Charging…" : "Test charge now"}
          </Button>
          <Button
            data-testid="save-auto-topup"
            onClick={handleSaveAutoTopup}
            disabled={updateAutoTopupMutation.isPending || !autoFormDirty}
          >
            {updateAutoTopupMutation.isPending ? "Saving…" : "Save settings"}
          </Button>
        </CardFooter>
      </Card>

      {autoTopupNotifications.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Recent auto-topup activity</CardTitle>
            <CardDescription>
              Every auto top-up attempt is logged here, failed ones included.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {autoTopupNotifications.slice(0, 10).map((n: NotificationItem) => {
              const ok = n.kind === "auto_topup_success";
              return (
                <div
                  key={n.id}
                  className="flex items-start gap-3 p-3 rounded-md border border-border bg-muted/30"
                >
                  {ok ? (
                    <CheckCircle2 className="h-4 w-4 text-green-500 mt-0.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-400 mt-0.5 shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{n.title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {n.message}
                    </p>
                    <p className="text-[11px] text-muted-foreground/80 mt-1">
                      {format(parseISO(n.createdAt), "MMM d, yyyy h:mm a")}
                    </p>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
      </>
      )}

      <RedeemPromoCard />

      {billing && (
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground mb-4">Add Credits</h2>
        <div className="grid md:grid-cols-3 gap-6">
          {loadingProducts ? (
            <>
              <Skeleton className="h-[300px] rounded-xl" />
              <Skeleton className="h-[300px] rounded-xl" />
              <Skeleton className="h-[300px] rounded-xl" />
            </>
          ) : products && products.length > 0 ? (
            products.map((product) => (
              <Card key={product.id} className="flex flex-col">
                <CardHeader>
                  <CardTitle>{product.name}</CardTitle>
                  <CardDescription>{product.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex-1">
                  <div className="mb-6">
                    <span className="text-4xl font-bold">{formatCurrency(product.unitAmountCents)}</span>
                  </div>
                  <ul className="space-y-3 text-sm">
                    <li className="flex items-center gap-2 text-muted-foreground">
                      <Check className="h-4 w-4 text-green-500" />
                      Adds {formatCurrency(product.creditCents)} to balance
                    </li>
                    <li className="flex items-center gap-2 text-muted-foreground">
                      <Check className="h-4 w-4 text-green-500" />
                      Never expires
                    </li>
                  </ul>
                </CardContent>
                <CardFooter>
                  <Button 
                    className="w-full" 
                    onClick={() => handleBuy(product.priceId)}
                    disabled={checkoutMutation.isPending}
                  >
                    <CreditCard className="mr-2 h-4 w-4" />
                    Buy now
                  </Button>
                </CardFooter>
              </Card>
            ))
          ) : (
            <div className="col-span-3 text-center py-12 text-muted-foreground bg-muted/30 rounded-xl border border-border border-dashed">
              No credit packs available at the moment.
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}

function RedeemPromoCard() {
  const redeem = useRedeemPromo();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [code, setCode] = React.useState("");

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) return;
    redeem.mutate(
      { data: { code: trimmed } },
      {
        onSuccess: (data) => {
          if (data.kind === "credit" && data.addedCents) {
            toast({
              title: "Promo redeemed",
              description: `Added $${(data.addedCents / 100).toFixed(2)} to your balance.`,
            });
          } else if (data.kind === "free_days" && data.freeUntil) {
            toast({
              title: "Promo redeemed",
              description: `Free billing until ${new Date(data.freeUntil).toLocaleString()}.`,
            });
          } else {
            toast({ title: "Promo redeemed" });
          }
          setCode("");
          queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        },
        onError: (e: any) =>
          toast({
            title: "Could not redeem",
            description: String(e?.message ?? "Invalid code"),
            variant: "destructive",
          }),
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Promo code</CardTitle>
        <CardDescription>Redeem a code for credit or a free billing period.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex gap-2 max-w-md">
          <Input
            placeholder="LAUNCH50"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            className="font-mono"
          />
          <Button type="submit" disabled={redeem.isPending || !code.trim()}>
            Redeem
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
