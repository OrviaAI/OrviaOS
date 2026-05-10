/** Hour (0–23) in IANA zone for `when`. */
export function hourInTimeZone(when: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    hour12: false,
    timeZone,
  }).formatToParts(when);
  const h = parts.find((p) => p.type === "hour")?.value;
  return Number(h ?? 0);
}

/**
 * Default retail SMS quiet window 21:00–08:59 local (TCPA-conscious).
 * Override with MARKETING_QUIET_START_HOUR / MARKETING_QUIET_END_HOUR (0–23).
 */
export function isMarketingQuietHours(when: Date, timeZone: string): boolean {
  const start = Number(process.env.MARKETING_QUIET_START_HOUR ?? 21);
  const end = Number(process.env.MARKETING_QUIET_END_HOUR ?? 9);
  const h = hourInTimeZone(when, timeZone);
  if (start > end) {
    return h >= start || h < end;
  }
  return h >= start && h < end;
}
