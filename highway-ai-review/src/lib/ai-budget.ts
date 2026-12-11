import type { AppDatabase } from "./types";

const perDay = 40;
const perMinute = 5;
const minute = 60_000;
const pacificDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
});

export function chargeGemini(db: AppDatabase, now: number) {
  const day = pacificDay.format(now);
  const previous = db.gemini_usage;
  const used = previous?.day === day ? previous.count : 0;
  const minuteStarts = (previous?.minuteStarts ?? []).filter((time) => now - time < minute);
  if (used >= perDay || minuteStarts.length >= perMinute) return false;
  db.gemini_usage = { day, count: used + 1, minuteStarts: [...minuteStarts, now] };
  return true;
}
