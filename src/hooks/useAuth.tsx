import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { User, Vendor } from "../types";
import { api } from "../utils/api";

interface Me { user: User | null; vendor: Vendor | null }
interface AuthCtx extends Me {
  loading: boolean;
  refresh: () => Promise<void>;
  setMe: (me: Me) => void;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me>({ user: null, vendor: null });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>("/auth/me"));
    } catch {
      setMe({ user: null, vendor: null });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  // Voice commands can change the profile (privacy, role): keep the session copy in step.
  useEffect(() => {
    const onChange = () => void refresh();
    window.addEventListener("vipani:data-changed", onChange);
    return () => window.removeEventListener("vipani:data-changed", onChange);
  }, [refresh]);

  const logout = useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    setMe({ user: null, vendor: null });
  }, []);

  return <Ctx.Provider value={{ ...me, loading, refresh, setMe, logout }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}

/** Where a signed-in user belongs. */
export function homePathFor(user: User | null): string {
  if (!user) return "/";
  if (!user.role || !user.onboarding_complete) return "/onboarding";
  if (user.role === "admin") return "/admin";
  if (user.role === "vendor") return "/vendor";
  return "/home";
}
