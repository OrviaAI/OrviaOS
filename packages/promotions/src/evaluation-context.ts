import { DateTime } from "luxon";

export type Weekday =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export interface EvaluationContext {
  nowUtc: string;
  timezone_anchor: "store" | "customer" | "utc";
  resolve_zone: string;
  local_time: {
    weekday: Weekday;
    hour: number;
    minute: number;
    calendar_date: string;
  };
  loyalty: { tier: string; points: number };
  product: Record<string, unknown>;
  cart: Record<string, unknown>;
  location: { id: string; state: string; municipality_code?: string };
}

export function buildEvaluationContext(input: {
  now: Date;
  promo_timezone_anchor: EvaluationContext["timezone_anchor"];
  locations_timezone: string;
  customer_timezone?: string | null;
  loyalty: EvaluationContext["loyalty"];
  product: EvaluationContext["product"];
  cart: EvaluationContext["cart"];
  location: EvaluationContext["location"];
}): EvaluationContext {
  const anchor = input.promo_timezone_anchor;
  const resolve_zone =
    anchor === "store"
      ? input.locations_timezone
      : anchor === "customer"
        ? input.customer_timezone ?? input.locations_timezone
        : "UTC";
  const dt = DateTime.fromJSDate(input.now, { zone: "utc" }).setZone(resolve_zone);
  const weekdayLong = dt.weekdayLong!.toLowerCase() as Weekday;
  return {
    nowUtc: input.now.toISOString()!,
    timezone_anchor: anchor,
    resolve_zone,
    local_time: {
      weekday: weekdayLong,
      hour: dt.hour,
      minute: dt.minute,
      calendar_date: dt.toISODate()!,
    },
    loyalty: input.loyalty,
    product: input.product,
    cart: input.cart,
    location: input.location,
  };
}
