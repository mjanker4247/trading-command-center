"use client";

import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { resetUserScopedClientState, sessionUserKey } from "@/lib/userScopedClientState";

export function UserScopedQueryReset() {
  const { data: session, status } = useSession();
  const queryClient = useQueryClient();
  const previousKey = useRef<string | null>(null);

  useEffect(() => {
    const key = sessionUserKey(session, status);
    if (key === null) return;
    if (previousKey.current === null) {
      previousKey.current = key;
      return;
    }
    if (previousKey.current !== key) {
      resetUserScopedClientState(queryClient);
      previousKey.current = key;
    }
  }, [queryClient, session, status]);

  return null;
}
