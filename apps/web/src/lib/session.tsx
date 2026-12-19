import React, { createContext, useContext } from "react";

export type SessionUser = {
  name: string;
  email: string;
  imageUrl: string | null;
};

export type Session = {
  mode: "demo" | "clerk";
  user: SessionUser | null;
  signOut: (() => void) | null;
};

// Without a Clerk key the app runs as one local user, matching the server's
// demo auth. Both sides decide from their own env, so set both keys together.
export const CLERK_PUBLISHABLE_KEY: string | undefined =
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || undefined;

export const DEMO_SESSION: Session = {
  mode: "demo",
  user: { name: "Demo user", email: "demo@example.com", imageUrl: null },
  signOut: null,
};

const SessionContext = createContext<Session>(DEMO_SESSION);

export function SessionProvider({
  value,
  children,
}: {
  value: Session;
  children: React.ReactNode;
}): React.JSX.Element {
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  return useContext(SessionContext);
}
