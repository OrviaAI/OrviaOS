import { randomUUID } from "node:crypto";
import { openPosAuthJson } from "@orvia/shared";
import type { CatalogLineItem } from "../services/dutchie-ingest.js";

/** Dutchie Plus read-only connector — OAuth token refresh, catalog fetch, webhook normalization. */

export interface DutchieCredentials {
  apiKey: string;
  refreshToken?: string;
  accessToken?: string;
  expiresAtEpochMs?: number;
}

export interface DutchieCatalogItem {
  externalId: string;
  name: string;
  sku?: string;
}

const DEFAULT_API_BASE = "https://api.pos.dutchie.com";

function apiBase(): string {
  return process.env.DUTCHIE_API_BASE ?? DEFAULT_API_BASE;
}

/**
 * Refresh OAuth access token when `DUTCHIE_OAUTH_TOKEN_URL` + client credentials are set;
 * otherwise stub-refresh for offline/mock (does not persist stub tokens — see sync persist gate).
 */
export async function refreshDutchieAccessToken(
  creds: DutchieCredentials
): Promise<DutchieCredentials> {
  if (!creds.refreshToken) return creds;

  const tokenUrl = process.env.DUTCHIE_OAUTH_TOKEN_URL;
  const clientId = process.env.DUTCHIE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.DUTCHIE_OAUTH_CLIENT_SECRET;

  if (tokenUrl && clientId && clientSecret) {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: creds.refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    });
    const res = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (res.ok) {
      const j = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (j.access_token) {
        return {
          ...creds,
          apiKey: "",
          accessToken: j.access_token,
          refreshToken: j.refresh_token ?? creds.refreshToken,
          expiresAtEpochMs: j.expires_in
            ? Date.now() + j.expires_in * 1000
            : Date.now() + 3600_000,
        };
      }
    }
  }

  void apiBase();
  /** Prefer dispensary API key as Bearer when present; stub token only for refresh-only mocks. */
  if (creds.apiKey) {
    return creds;
  }
  return {
    ...creds,
    accessToken: creds.accessToken ?? "stub-access-token",
    expiresAtEpochMs: Date.now() + 3600_000,
  };
}

/** Exported for sync — merges envelope-decrypted secrets from stored `auth_json`. */
export function credentialsFromAuthJson(authJson: unknown): DutchieCredentials {
  const o = openPosAuthJson(authJson);
  const raw = (authJson ?? {}) as Record<string, unknown>;
  const accessToken =
    typeof raw.accessToken === "string"
      ? raw.accessToken
      : typeof raw.access_token === "string"
        ? raw.access_token
        : undefined;
  const expiresAtEpochMs =
    typeof raw.expiresAtEpochMs === "number"
      ? raw.expiresAtEpochMs
      : typeof raw.expires_at_epoch_ms === "number"
        ? raw.expires_at_epoch_ms
        : undefined;
  return {
    apiKey: o.apiKey ?? "",
    refreshToken: o.refreshToken,
    accessToken,
    expiresAtEpochMs,
  };
}

/**
 * Pull catalog snapshot. Uses live HTTP when `apiKey` is set and `DUTCHIE_INTEGRATION_MODE=live`,
 * otherwise returns deterministic fixtures for offline CI.
 */
export async function fetchDutchieCatalogSnapshot(
  authJsonOrCreds: unknown | DutchieCredentials
): Promise<DutchieCatalogItem[]> {
  const creds =
    authJsonOrCreds &&
    typeof authJsonOrCreds === "object" &&
    "apiKey" in (authJsonOrCreds as object)
      ? (authJsonOrCreds as DutchieCredentials)
      : credentialsFromAuthJson(authJsonOrCreds);
  const mode = process.env.DUTCHIE_INTEGRATION_MODE ?? "mock";
  const bearer = creds.accessToken || creds.apiKey;
  if (mode === "live" && bearer) {
    const url = `${apiBase().replace(/\/$/, "")}/dispensary/products`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${bearer}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      throw new Error(`dutchie_catalog_http_${res.status}`);
    }
    const data = (await res.json()) as { data?: DutchieCatalogItem[] };
    return Array.isArray(data.data) ? data.data : [];
  }

  return [
    { externalId: "mock-flower-1", name: "Mock Flower 3.5g", sku: "MF-35" },
    { externalId: "mock-vape-1", name: "Mock Cart 1g", sku: "MV-10" },
  ];
}

/** Normalize Dutchie webhook payloads to internal ingest shape. */
export function normalizeDutchieWebhookPayload(body: Record<string, unknown>): {
  externalEventId: string;
  entity: string;
} {
  const externalEventId = String(body.event_id ?? body.id ?? randomUUID());
  const entity = String(body.resource ?? body.type ?? "unknown");
  return { externalEventId, entity };
}

/** Pull catalog rows from arbitrary Dutchie webhook / poll JSON shapes. */
export function extractCatalogLinesFromDutchiePayload(
  body: Record<string, unknown>
): CatalogLineItem[] {
  const items: CatalogLineItem[] = [];
  const push = (raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const o = raw as Record<string, unknown>;
    const externalId = String(o.external_id ?? o.externalId ?? o.id ?? "");
    const name = String(o.name ?? o.title ?? "Unknown");
    if (!externalId) return;
    const sku = o.sku ? String(o.sku) : undefined;
    const quantity =
      typeof o.quantity === "number"
        ? o.quantity
        : typeof o.qty === "number"
          ? o.qty
          : typeof o.available_quantity === "number"
            ? o.available_quantity
            : undefined;
    items.push({ externalId, name, sku, quantity });
  };

  if (Array.isArray(body.items)) body.items.forEach(push);
  if (Array.isArray(body.data)) body.data.forEach(push);
  const payload = body.payload;
  if (payload && typeof payload === "object") {
    const p = payload as Record<string, unknown>;
    if (Array.isArray(p.items)) p.items.forEach(push);
    if (Array.isArray(p.inventory)) p.inventory.forEach(push);
  }
  const product = body.product;
  if (product && typeof product === "object") push(product);

  return items;
}
