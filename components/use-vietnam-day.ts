"use client";
import { useEffect, useState } from "react";
import { adminTodayIso } from "@/lib/admin-date";
export function useVietnamDay() {
  const [today, setToday] = useState(() => adminTodayIso());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timer);
      const now = new Date();
      const day = adminTodayIso(now);
      setToday(day);
      const midnight = new Date(`${day}T00:00:00+07:00`);
      const nextDay = midnight.getTime() + 24 * 60 * 60 * 1000;
      timer = setTimeout(refresh, Math.max(nextDay - now.getTime(), 1));
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}
