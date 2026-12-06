"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiGet, apiRequest } from "@/lib/api";

// Holds the signed-in user and the CSRF token in memory. The session itself is
// an HttpOnly cookie that script cannot read.
// status: "loading" | "authenticated" | "anonymous" | "unavailable"
const SessionContext = createContext(null);

export function SessionProvider({ children }) {
  const [state, setState] = useState({ status: "loading", user: null, csrfToken: null });

  const load = useCallback(() => {
    apiGet("/v1/auth/me").then((res) => {
      if (res.kind === "ok") setState({ status: "authenticated", user: res.data.user, csrfToken: res.data.csrfToken });
      else if (res.kind === "http_error" && res.status === 401) setState({ status: "anonymous", user: null, csrfToken: null });
      else if (res.kind !== "aborted") setState({ status: "unavailable", user: null, csrfToken: null });
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const value = useMemo(
    () => ({
      ...state,
      refresh: load,
      signedIn: (user, csrfToken) => setState({ status: "authenticated", user, csrfToken }),
      setUser: (user) => setState((s) => ({ ...s, user })),
      async signOut() {
        const res = await apiRequest("POST", "/v1/auth/logout", { body: {}, csrfToken: state.csrfToken });
        if (res.kind === "ok" || res.status === 401) setState({ status: "anonymous", user: null, csrfToken: null });
        return res;
      },
    }),
    [state, load],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
