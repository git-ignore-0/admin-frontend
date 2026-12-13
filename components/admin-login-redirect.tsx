"use client";

import { redirect, usePathname, useSearchParams } from "next/navigation";
import { loginHref } from "@/lib/admin-navigation";

// The server layout has already rejected the session. Only the router knows the deep link.
export function AdminLoginRedirect() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  return redirect(loginHref(query ? `${pathname}?${query}` : pathname));
}
