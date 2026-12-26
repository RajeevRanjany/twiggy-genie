"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "./api";

export interface SessionInfo {
  user: { id: string; email: string | null; plan: string } | null;
  has_profile?: boolean;
}

export function useSession(options: { requireProfile?: boolean } = {}) {
  const router = useRouter();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const requireProfile = options.requireProfile ?? true;

  useEffect(() => {
    let active = true;
    api<SessionInfo>("/api/auth/session")
      .then((info) => {
        if (!active) return;
        if (!info.user) router.replace("/login");
        else if (requireProfile && !info.has_profile) router.replace("/onboarding");
        else setSession(info);
      })
      .catch(() => active && router.replace("/login"));
    return () => {
      active = false;
    };
  }, [router, requireProfile]);

  return session;
}
