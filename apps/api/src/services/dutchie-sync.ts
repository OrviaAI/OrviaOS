import type { Prisma } from "@orvia/db";
import { prisma } from "@orvia/db";
import { sealPosAuthJson } from "@orvia/shared";
import {
  credentialsFromAuthJson,
  fetchDutchieCatalogSnapshot,
  refreshDutchieAccessToken,
} from "../connectors/dutchie.js";
import { ingestCatalogLines } from "../services/dutchie-ingest.js";

function circuitMaxFailures(): number {
  const n = Number(process.env.DUTCHIE_CIRCUIT_MAX_FAILURES ?? 8);
  return Number.isFinite(n) && n > 0 ? n : 8;
}

export async function runDutchieCatalogSync(params: {
  tenantId: string;
  posConnectionId: string;
}): Promise<{ items: number; mapped: number; conflicts: string[] }> {
  const conn = await prisma.posConnection.findFirst({
    where: { id: params.posConnectionId, tenantId: params.tenantId },
  });
  if (!conn) {
    throw Object.assign(new Error("no_connector"), { code: "NO_CONNECTOR" });
  }

  if (conn.status === "paused") {
    throw Object.assign(new Error("connector_paused"), { code: "CONNECTOR_PAUSED" });
  }

  const rawAuth = (conn.authJson ?? {}) as Record<string, unknown>;
  const prevAccess =
    typeof rawAuth.accessToken === "string" ? rawAuth.accessToken : undefined;

  let creds = credentialsFromAuthJson(conn.authJson);
  creds = await refreshDutchieAccessToken(creds);

  if (
    process.env.DUTCHIE_OAUTH_TOKEN_URL &&
    creds.accessToken &&
    creds.accessToken !== prevAccess
  ) {
    const mergedRaw: Record<string, unknown> = {
      ...rawAuth,
      accessToken: creds.accessToken,
      expiresAtEpochMs: creds.expiresAtEpochMs,
    };
    if (creds.refreshToken) mergedRaw.refreshToken = creds.refreshToken;
    await prisma.posConnection.update({
      where: { id: conn.id },
      data: { authJson: sealPosAuthJson(mergedRaw) as Prisma.InputJsonValue },
    });
  }

  const snap = await fetchDutchieCatalogSnapshot(creds);
  const lines = snap.map((s) => ({
    externalId: s.externalId,
    name: s.name,
    sku: s.sku,
    quantity: undefined as number | undefined,
  }));
  const ingested = await ingestCatalogLines({
    tenantId: params.tenantId,
    posConnectionId: conn.id,
    items: lines,
  });

  await prisma.posConnection.update({
    where: { id: conn.id },
    data: {
      lastSyncAt: new Date(),
      status: "active",
      lastErrorAt: null,
      consecutiveFailures: 0,
    },
  });

  return { items: snap.length, mapped: ingested.mapped, conflicts: ingested.conflicts };
}

export async function markDutchieFailure(posConnectionId: string): Promise<void> {
  const conn = await prisma.posConnection.findUnique({
    where: { id: posConnectionId },
  });
  if (!conn) return;

  const failures = conn.consecutiveFailures + 1;
  const max = circuitMaxFailures();
  const paused = failures >= max;

  const prevHealth =
    conn.healthJson && typeof conn.healthJson === "object"
      ? (conn.healthJson as Record<string, unknown>)
      : {};

  const healthJson: Record<string, unknown> = {
    ...prevHealth,
    last_failure_at: new Date().toISOString(),
    ...(paused
      ? {
          circuit_paused_at: new Date().toISOString(),
          circuit_reason: `consecutive_failures_${failures}`,
        }
      : {}),
  };

  await prisma.posConnection.update({
    where: { id: posConnectionId },
    data: {
      lastErrorAt: new Date(),
      consecutiveFailures: failures,
      status: paused ? "paused" : "degraded",
      healthJson: healthJson as Prisma.InputJsonValue,
    },
  });
}
