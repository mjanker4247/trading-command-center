"use client";

import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { prefetchAppData } from "@/lib/prefetchPortfolioData";
import { sessionUserKey } from "@/lib/userScopedClientState";

export function AppDataWarmup() {
  const { data: session, status } = useSession();
  const queryClient = useQueryClient();
  const warmedUserKey = useRef<string | null>(null);

  useEffect(() => {
    const key = sessionUserKey(session, status);
    if (status !== "authenticated" || key === null || warmedUserKey.current === key) return;
    warmedUserKey.current = key;
    void prefetchAppData(queryClient);
  }, [session, status, queryClient]);

  return null;
}
