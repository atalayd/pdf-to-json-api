import React from "react";
import { Link, useLocation } from "wouter";
import { LayoutDashboard, PlaySquare, Key, FileJson, CreditCard, LogOut, Menu, AlertTriangle, Users, Webhook, Library, Layers, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useGetMe, useListReviewQueue, getListReviewQueueQueryKey, useGetAdminMe, getGetAdminMeQueryKey } from "@workspace/api-client-react";
import { NotificationsBell } from "./NotificationsBell";
import { BrandMark } from "./BrandMark";
import { useSession } from "@/lib/session";

const baseNavItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/playground", label: "Playground", icon: PlaySquare },
  { href: "/bulk", label: "Bulk Upload", icon: Layers },
  { href: "/schemas", label: "Saved Schemas", icon: Library },
  { href: "/keys", label: "API Keys", icon: Key },
  { href: "/extractions", label: "Extractions", icon: FileJson },
  { href: "/webhooks", label: "Webhooks", icon: Webhook },
  { href: "/billing", label: "Billing", icon: CreditCard },
];
const reviewerNavItem = { href: "/reviewer", label: "Review Queue", icon: Users };
const adminNavItem = { href: "/admin", label: "Admin", icon: Shield };

export function AppShell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { mode, user, signOut } = useSession();
  const { data: me } = useGetMe();
  // Probe the reviewer endpoint once. If the user is on the allowlist
  // they get the nav link; otherwise the (silently-failing) 403 hides it.
  const reviewQueueQuery = useListReviewQueue(undefined, {
    query: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 60_000,
      queryKey: getListReviewQueueQueryKey(),
    },
  });
  const isReviewer = reviewQueueQuery.isSuccess;
  // Admin nav link appears only when /admin/me succeeds (server-side
  // allowlist check); 403 silently hides it.
  const adminQuery = useGetAdminMe({
    query: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 60_000,
      queryKey: getGetAdminMeQueryKey(),
    },
  });
  const isAdmin = adminQuery.isSuccess && adminQuery.data?.isAdmin === true;
  let navItems = baseNavItems;
  if (isReviewer) navItems = [...navItems, reviewerNavItem];
  if (isAdmin) navItems = [...navItems, adminNavItem];

  const balance = me?.creditCents ?? 0;
  const threshold = me?.lowCreditThresholdCents ?? 500;
  const showLowCredit = Boolean(me) && balance < threshold;
  const lowCreditFmt = (cents: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(cents / 100);

  const NavLinks = () => (
    <nav className="flex flex-col gap-1 py-4">
      {navItems.map((item) => {
        const isActive = location === item.href;
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
              isActive
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            <Icon className="h-4 w-4" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  const UserMenu = () => (
    <div className="mt-auto border-t p-4 flex items-center justify-between">
      <div className="flex items-center gap-3 overflow-hidden">
        <Avatar className="h-9 w-9 border border-border">
          {user?.imageUrl && <AvatarImage src={user.imageUrl} />}
          <AvatarFallback>{user?.name.charAt(0) ?? "?"}</AvatarFallback>
        </Avatar>
        <div className="flex flex-col overflow-hidden">
          <span className="text-sm font-medium truncate">{user?.name ?? "Signed in"}</span>
          <span className="text-xs text-muted-foreground truncate">
            {mode === "demo" ? "Local demo, no sign-in" : user?.email}
          </span>
        </div>
      </div>
      {signOut && (
        <Button variant="ghost" size="icon" onClick={signOut} title="Sign out" aria-label="Sign out">
          <LogOut className="h-4 w-4" />
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex min-h-[100dvh] bg-background">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 flex-col border-r bg-card/50">
        <div className="h-16 flex items-center px-6 border-b">
          <Link href="/dashboard" className="flex items-center gap-2">
            <BrandMark />
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto px-3">
          <NavLinks />
        </div>
        <UserMenu />
      </aside>

      {/* Mobile Topbar */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-16 border-b bg-background z-50 flex items-center justify-between px-4">
        <Link href="/dashboard" className="flex items-center gap-2">
          <BrandMark />
        </Link>
        <div className="flex items-center gap-1">
        <NotificationsBell />
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="flex flex-col p-0 w-72">
            <div className="h-16 flex items-center px-6 border-b">
              <BrandMark />
            </div>
            <div className="flex-1 overflow-y-auto px-3 pt-4">
              <NavLinks />
            </div>
            <UserMenu />
          </SheetContent>
        </Sheet>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 md:pt-0 pt-16">
        <div className="hidden md:flex items-center justify-end gap-3 px-4 md:px-8 h-12 border-b">
          {mode === "demo" && <DemoBadge />}
          <NotificationsBell />
        </div>
        {mode === "demo" && (
          <div className="md:hidden border-b px-4 py-2 flex justify-center">
            <DemoBadge />
          </div>
        )}
        {showLowCredit && (
          <div
            data-testid="low-credit-banner"
            className="border-b border-amber-500/40 bg-amber-500/10 text-amber-100 px-4 md:px-8 py-3"
          >
            <div className="max-w-6xl mx-auto flex items-center gap-3 text-sm">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span className="flex-1">
                <span className="font-semibold">Low credit balance.</span>{" "}
                You have <span className="font-mono">{lowCreditFmt(balance)}</span> remaining
                {threshold > 0 && (
                  <> (alert threshold {lowCreditFmt(threshold)})</>
                )}.
              </span>
              <Button asChild size="sm" variant="outline" className="border-amber-400/40 text-amber-100 hover:bg-amber-500/20 hover:text-amber-50">
                <Link href="/billing">Add credits</Link>
              </Button>
            </div>
          </div>
        )}
        <div className="flex-1 max-w-6xl w-full mx-auto p-4 md:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}

function DemoBadge() {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
      <span className="h-1.5 w-1.5 rounded-full bg-primary" />
      Demo mode: mock model, sample PDFs only
    </span>
  );
}
