import React, { useEffect, useRef } from "react";
import { Switch, Route, useLocation, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ClerkProvider, SignIn, SignUp, Show, useClerk, useUser } from "@clerk/react";
import { dark } from "@clerk/themes";
import { MotionConfig } from "framer-motion";
import { CLERK_PUBLISHABLE_KEY, DEMO_SESSION, SessionProvider, type Session } from "@/lib/session";
import NotFound from "@/pages/not-found";

import { Home } from "@/pages/home";
import { Dashboard } from "@/pages/dashboard";
import { Playground } from "@/pages/playground";
import { Keys } from "@/pages/keys";
import { Extractions } from "@/pages/extractions";
import { Billing } from "@/pages/billing";
import { Docs } from "@/pages/docs";
import { Result } from "@/pages/result";
import { Reviewer } from "@/pages/reviewer";
import { Webhooks } from "@/pages/webhooks";
import { SavedSchemas } from "@/pages/schemas";
import { BulkUpload } from "@/pages/bulk";
import { Admin } from "@/pages/admin";

import { AppShell } from "@/components/layout/AppShell";

const queryClient = new QueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

const clerkAppearance = {
  theme: dark,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "hsl(188 100% 50%)",
    colorForeground: "hsl(210 40% 98%)",
    colorMutedForeground: "hsl(215 20.2% 65.1%)",
    colorDanger: "hsl(0 62.8% 30.6%)",
    colorBackground: "hsl(222 33% 8%)",
    colorInput: "hsl(217 32% 17%)",
    colorInputForeground: "hsl(210 40% 98%)",
    colorNeutral: "hsl(217 32% 17%)",
    fontFamily: "var(--app-font-sans)",
    borderRadius: "0.5rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-card rounded-xl w-[440px] max-w-full overflow-hidden border border-border shadow-md",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-foreground font-semibold tracking-tight",
    headerSubtitle: "text-muted-foreground",
    socialButtonsBlockButtonText: "text-foreground font-medium",
    formFieldLabel: "text-foreground font-medium text-sm",
    footerActionLink: "text-primary hover:text-primary/90 font-medium",
    footerActionText: "text-muted-foreground",
    dividerText: "text-muted-foreground",
    identityPreviewEditButton: "text-primary hover:text-primary/90",
    formFieldSuccessText: "text-green-500",
    alertText: "text-destructive",
    logoBox: "h-10 mb-4",
    logoImage: "h-full w-auto object-contain",
    socialButtonsBlockButton: "border border-border hover:bg-muted/50 transition-colors",
    formButtonPrimary: "bg-primary text-primary-foreground hover:bg-primary/90 transition-colors font-medium",
    formFieldInput: "bg-background border border-input text-foreground rounded-md focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-none",
    footerAction: "gap-2",
    dividerLine: "bg-border",
    alert: "bg-destructive/10 border border-destructive text-destructive",
    otpCodeFieldInput: "border-input bg-background text-foreground",
    formFieldRow: "gap-4",
    main: "gap-6",
  },
};

function ClerkHome() {
  return (
    <>
      <Show when="signed-in">
        <Redirect to="/dashboard" />
      </Show>
      <Show when="signed-out">
        <Home />
      </Show>
    </>
  );
}

function ClerkGuard({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Show when="signed-in">{children}</Show>
      <Show when="signed-out">
        <Redirect to="/sign-in" />
      </Show>
    </>
  );
}

function OpenGuard({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

const appRoutes: [string, React.ComponentType][] = [
  ["/dashboard", Dashboard],
  ["/playground", Playground],
  ["/keys", Keys],
  ["/extractions", Extractions],
  ["/billing", Billing],
  ["/webhooks", Webhooks],
  ["/schemas", SavedSchemas],
  ["/bulk", BulkUpload],
  ["/reviewer", Reviewer],
  ["/admin", Admin],
];

function AppRoutes({
  home,
  guard: Guard,
  signIn,
  signUp,
}: {
  home: React.ComponentType;
  guard: React.ComponentType<{ children: React.ReactNode }>;
  signIn: React.ComponentType;
  signUp: React.ComponentType;
}) {
  return (
    <Switch>
      <Route path="/" component={home} />
      <Route path="/docs" component={Docs} />
      <Route path="/result/:id" component={Result} />
      <Route path="/sign-in/*?" component={signIn} />
      <Route path="/sign-up/*?" component={signUp} />
      {appRoutes.map(([path, Component]) => (
        <Route key={path} path={path}>
          <Guard>
            <AppShell>
              <Component />
            </AppShell>
          </Guard>
        </Route>
      ))}
      <Route component={NotFound} />
    </Switch>
  );
}

function ToPlayground() {
  return <Redirect to="/playground" />;
}

function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
    </div>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const queryClient = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (
        prevUserIdRef.current !== undefined &&
        prevUserIdRef.current !== userId
      ) {
        queryClient.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, queryClient]);

  return null;
}

function ClerkSessionBridge({ children }: { children: React.ReactNode }) {
  const { user } = useUser();
  const { signOut } = useClerk();
  const session: Session = {
    mode: "clerk",
    user: user
      ? {
          name: user.fullName || user.firstName || "Signed in",
          email: user.primaryEmailAddress?.emailAddress ?? "",
          imageUrl: user.imageUrl ?? null,
        }
      : null,
    signOut: () => void signOut(),
  };
  return <SessionProvider value={session}>{children}</SessionProvider>;
}

function ClerkApp({ publishableKey }: { publishableKey: string }) {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: "Welcome back",
            subtitle: "Sign in to PDF to JSON API",
          },
        },
        signUp: {
          start: {
            title: "Create an account",
            subtitle: "Start extracting data from PDFs",
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <ClerkSessionBridge>
          <AppRoutes home={ClerkHome} guard={ClerkGuard} signIn={SignInPage} signUp={SignUpPage} />
        </ClerkSessionBridge>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function DemoApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider value={DEMO_SESSION}>
        <AppRoutes home={Home} guard={OpenGuard} signIn={ToPlayground} signUp={ToPlayground} />
      </SessionProvider>
    </QueryClientProvider>
  );
}

function App() {
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <WouterRouter base={basePath}>
          {CLERK_PUBLISHABLE_KEY ? <ClerkApp publishableKey={CLERK_PUBLISHABLE_KEY} /> : <DemoApp />}
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </MotionConfig>
  );
}

export default App;
