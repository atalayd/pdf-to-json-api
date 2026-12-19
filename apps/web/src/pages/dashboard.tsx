import React from "react";
import {
  useGetUsageSummary,
  useGetDailyUsage,
  useListExtractions,
  useGetMe,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Activity, Clock, FileText, CheckCircle2, XCircle, AlertTriangle, Zap, Inbox } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { format, parseISO } from "date-fns";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { resultOf } from "@/lib/outcome";

export function Dashboard() {
  const { data: summary, isLoading: loadingSummary } = useGetUsageSummary();
  const { data: dailyUsage, isLoading: loadingDaily } = useGetDailyUsage();
  const { data: extractionPage, isLoading: loadingExtractions } = useListExtractions({ limit: 8 });
  const extractions = extractionPage?.items;
  const { data: me } = useGetMe();

  const formatCurrency = (cents: number) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(cents / 100);
  };

  const balance = me?.creditCents ?? 0;
  const threshold = me?.lowCreditThresholdCents ?? 500;
  const showLowCredit = Boolean(me) && balance < threshold;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Dashboard</h1>
        <p className="text-muted-foreground mt-1">Overview of your API usage and recent extractions.</p>
      </div>

      {showLowCredit && (
        <Card
          data-testid="low-credit-card"
          className="border-amber-500/40 bg-amber-500/5"
        >
          <CardHeader className="flex flex-row items-start gap-3 space-y-0 pb-3">
            <AlertTriangle className="h-5 w-5 text-amber-400 mt-0.5 shrink-0" />
            <div className="flex-1">
              <CardTitle className="text-base text-amber-100">
                Low credit balance
              </CardTitle>
              <CardDescription className="text-amber-200/80 mt-1">
                Your balance ({formatCurrency(balance)}) is below your alert
                threshold of {formatCurrency(threshold)}. Top up now to avoid
                blocked extractions.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 pt-0 pl-12">
            <Button asChild size="sm">
              <Link href="/billing">
                <Zap className="h-3.5 w-3.5 mr-1.5" />
                Add credits
              </Link>
            </Button>
            {!me?.autoTopupEnabled && (
              <Button asChild size="sm" variant="outline">
                <Link href="/billing#auto-topup">Set up auto-topup</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Stats Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Calls This Month</CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {loadingSummary ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="text-2xl font-bold">{summary?.callsThisMonth?.toLocaleString() || 0}</div>
            )}
            <div className="text-xs text-muted-foreground mt-1">
              {loadingSummary ? (
                <Skeleton className="h-4 w-32 mt-1" />
              ) : summary?.totalCalls ? (
                `All-time success rate: ${(summary.successRate * 100).toFixed(1)}%`
              ) : (
                "All-time success rate: -"
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Avg Latency</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {loadingSummary ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <div className="text-2xl font-bold">{summary?.avgLatencyMs ? `${summary.avgLatencyMs.toFixed(0)}ms` : '-'}</div>
            )}
            <p className="text-xs text-muted-foreground mt-1">Across all document types</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Avg Pages/Doc</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {loadingSummary ? (
              <Skeleton className="h-8 w-16" />
            ) : (
              <div className="text-2xl font-bold">{summary?.avgPagesPerDoc ? summary.avgPagesPerDoc.toFixed(1) : '-'}</div>
            )}
            <p className="text-xs text-muted-foreground mt-1">Pages processed per request</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Spend</CardTitle>
            <span className="font-mono text-muted-foreground text-sm">$</span>
          </CardHeader>
          <CardContent>
            {loadingSummary ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <div className="text-2xl font-bold">{formatCurrency(summary?.totalSpendCents || 0)}</div>
            )}
            <p className="text-xs text-muted-foreground mt-1">All time</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-7">
        {/* Chart */}
        <Card className="md:col-span-4">
          <CardHeader>
            <CardTitle>Usage Overview</CardTitle>
            <CardDescription>API calls over the last 30 days</CardDescription>
          </CardHeader>
          <CardContent className="px-2">
            {loadingDaily ? (
              <div className="h-[300px] flex items-center justify-center">
                <Skeleton className="h-full w-full" />
              </div>
            ) : dailyUsage && dailyUsage.length > 0 ? (
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyUsage} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis 
                      dataKey="date" 
                      tickFormatter={(val) => format(parseISO(val), 'MMM d')}
                      stroke="hsl(var(--muted-foreground))"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis 
                      stroke="hsl(var(--muted-foreground))" 
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip 
                      cursor={{ fill: 'hsl(var(--muted))' }}
                      contentStyle={{ backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--border))', borderRadius: '8px' }}
                      labelFormatter={(val) => format(parseISO(val as string), 'MMM d, yyyy')}
                    />
                    <Bar dataKey="calls" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-[300px] flex flex-col items-center justify-center text-muted-foreground">
                <Activity className="h-10 w-10 mb-4 opacity-20" />
                <p>No usage data available for the last 30 days.</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Extractions */}
        <Card className="md:col-span-3 flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="space-y-1">
              <CardTitle>Recent Extractions</CardTitle>
              <CardDescription>Latest API and playground calls</CardDescription>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/extractions">View all</Link>
            </Button>
          </CardHeader>
          <CardContent className="flex-1">
            {loadingExtractions ? (
              <div className="space-y-4">
                {[...Array(5)].map((_, i) => (
                  <div key={i} className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-8 w-8 rounded-full" />
                      <div className="space-y-2">
                        <Skeleton className="h-4 w-32" />
                        <Skeleton className="h-3 w-20" />
                      </div>
                    </div>
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                ))}
              </div>
            ) : extractions && extractions.length > 0 ? (
              <div className="space-y-4">
                {extractions.map((ext) => {
                  const result = resultOf(ext);
                  return (
                    <div key={ext.id} className="flex items-center justify-between group">
                      <div className="flex items-center gap-3 min-w-0">
                        {result.tone === "review" ? (
                          <Inbox className="h-5 w-5 text-amber-500 shrink-0" />
                        ) : result.tone === "ok" ? (
                          <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
                        ) : (
                          <XCircle className="h-5 w-5 text-destructive shrink-0" />
                        )}
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-medium truncate" title={ext.filename || ext.id}>
                            {ext.filename || ext.id}
                          </span>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>{format(parseISO(ext.createdAt), 'MMM d, h:mm a')}</span>
                            <span>•</span>
                            <span className="capitalize">{ext.documentType?.replace(/_/g, " ") || 'Auto'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-muted-foreground hidden sm:inline-block">{ext.latencyMs}ms</span>
                        <Badge
                          variant={result.tone === "ok" ? "secondary" : result.tone === "review" ? "outline" : "destructive"}
                          className={`text-[10px] px-1.5 py-0 h-5 ${
                            result.tone === "review" ? "border-amber-500/40 text-amber-700 dark:text-amber-400" : ""
                          }`}
                        >
                          {result.label}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-3 pb-8">
                <FileText className="h-12 w-12 text-muted-foreground/30" />
                <div>
                  <p className="text-sm font-medium">No extractions yet</p>
                  <p className="text-xs text-muted-foreground mt-1">Run one of the samples and it will show up here.</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
                  <Button asChild size="sm">
                    <Link href="/playground">Open the Playground</Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/docs">Read the docs</Link>
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
