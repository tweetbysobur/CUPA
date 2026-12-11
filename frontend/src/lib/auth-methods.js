"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";

// Which sign-in methods the server accepts right now. null while loading.
// Password needs email delivery for verification, so it is off while email is off.
export function useAuthMethods() {
  const [methods, setMethods] = useState(null);
  useEffect(() => {
    let live = true;
    apiRequest("GET", "/v1/auth/methods").then((res) => {
      if (!live) return;
      // If the check itself fails, keep the password form: the server still refuses what it cannot do.
      setMethods(res.kind === "ok" ? res.data : { password: true, google: true });
    });
    return () => {
      live = false;
    };
  }, []);
  return methods;
}
