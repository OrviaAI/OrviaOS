import { Queue, Worker } from "bullmq";
import { prisma, withTenant } from "@orvia/db";
import { incrementalMeilisearchIndex } from "./catalog-index.js";
import { reconcileLoyaltyBalances } from "./loyalty-reconcile.js";
import { pollDutchieConnectorsViaApi } from "./poll-dutchie-api.js";
import { runSegmentRollups } from "./segment-rollups.js";
import { dispatchPendingTwilioSms } from "./twilio-dispatch.js";

const connection = {
  host: process.env.REDIS_HOST ?? "127.0.0.1",
  port: Number(process.env.REDIS_PORT ?? 6379),
};

async function reconcileOutboundSms(): Promise<void> {
  const dispatch = await dispatchPendingTwilioSms();
  console.log(`[sms.dispatch] submitted_batch=${dispatch.sent}`);

  const stuck = await prisma.outboundMessage.findMany({
    where: {
      status: "pending_send",
      createdAt: { lt: new Date(Date.now() - 15 * 60 * 1000) },
    },
    take: 100,
  });
  console.log(`[sms.reconcile] stuck pending_send count=${stuck.length}`);
}

async function expireStaleReservations(): Promise<void> {
  const stale = await prisma.reservation.findMany({
    where: {
      status: "held",
      holdUntil: { lt: new Date() },
    },
    take: 50,
    include: { lines: true },
  });

  for (const resv of stale) {
    try {
      await withTenant(resv.tenantId, async (tx) => {
        const cur = await tx.reservation.findFirst({
          where: { id: resv.id, tenantId: resv.tenantId },
          include: { lines: true },
        });
        if (!cur || cur.status !== "held") return;

        for (const line of cur.lines) {
          await tx.$executeRaw`
            UPDATE inventory_positions
            SET quantity_reserved = quantity_reserved - ${line.quantity},
                pos_snapshot_at = now(),
                row_version = row_version + 1
            WHERE tenant_id = ${resv.tenantId}::uuid
              AND location_id = ${resv.locationId}::uuid
              AND package_id = ${line.packageId}::uuid`;
        }

        await tx.reservation.update({
          where: { id: cur.id },
          data: { status: "expired", conflictReason: "ttl_elapsed" },
        });
      });
      console.log(`[reservation.expire] released ${resv.id}`);
    } catch (e) {
      console.error("[reservation.expire]", resv.id, e);
    }
  }
}

async function indexCatalogFanout(): Promise<void> {
  const r = await incrementalMeilisearchIndex();
  console.log(`[catalog.index] tenant_batches=${r.batches}`);
}

async function economicsRollup(): Promise<void> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);

  const tenants = await prisma.tenant.findMany({ select: { id: true }, take: 50 });
  for (const t of tenants) {
    await prisma.tenantMonthlyEconomicsSnapshot.upsert({
      where: {
        tenantId_periodStart: { tenantId: t.id, periodStart: start },
      },
      create: {
        tenantId: t.id,
        periodStart: start,
        aiUsdMicros: 0n,
        smsUsdMicros: 0n,
        storageUsdMicros: 0n,
        computeUsdMicros: 0n,
        stripeNetUsdMicros: 0n,
      },
      update: {},
    });
  }
  console.log(`[economics] snapshot rollup tenants=${tenants.length}`);
}

async function segmentRollupsJob(): Promise<void> {
  await runSegmentRollups();
}

async function embeddingSweep(): Promise<void> {
  const dirty = await prisma.sku.count({ where: { embeddingDirty: true } });
  console.log(`[embeddings] Phase 2 — dirty sku rows=${dirty} (no-op indexer)`);
}

async function claimScheduledJob(jobKey: string, periodStart: Date, workerId: string): Promise<boolean> {
  try {
    await prisma.scheduledJobClaim.create({
      data: { jobKey, periodStart, workerId },
    });
    return true;
  } catch {
    return false;
  }
}

const scheduledQueue = new Queue("scheduled", { connection });
const opsQueue = new Queue("orvia.ops", { connection });

await scheduledQueue.add(
  "sms.reconcile",
  {},
  {
    repeat: { pattern: "*/15 * * * *" },
    jobId: "sms-reconcile-repeat",
  }
);

await opsQueue.add(
  "reservation.expire",
  {},
  {
    repeat: { pattern: "*/5 * * * *" },
    jobId: "reservation-expire-repeat",
  }
);

await opsQueue.add(
  "catalog.index",
  {},
  {
    repeat: { pattern: "*/10 * * * *" },
    jobId: "catalog-index-repeat",
  }
);

await opsQueue.add(
  "economics.rollup",
  {},
  {
    repeat: { pattern: "15 */6 * * *" },
    jobId: "economics-rollup-repeat",
  }
);

await opsQueue.add(
  "segments.rollups",
  {},
  {
    repeat: { pattern: "0 */2 * * *" },
    jobId: "segments-rollups-repeat",
  }
);

await opsQueue.add(
  "embeddings.sweep",
  {},
  {
    repeat: { pattern: "*/15 * * * *" },
    jobId: "embeddings-sweep-repeat",
  }
);

await opsQueue.add(
  "connector.poll",
  {},
  {
    repeat: { pattern: "15 * * * *" },
    jobId: "connector-poll-repeat",
  }
);

await opsQueue.add(
  "loyalty.reconcile",
  {},
  {
    repeat: { pattern: "40 */6 * * *" },
    jobId: "loyalty-reconcile-repeat",
  }
);

new Worker(
  "scheduled",
  async (job) => {
    if (job.name === "sms.reconcile") {
      const workerId = process.env.WORKER_ID ?? `worker-${process.pid}`;
      const periodBucket = new Date(Math.floor(Date.now() / 900_000) * 900_000);
      const claimed = await claimScheduledJob("sms.reconcile", periodBucket, workerId);
      if (!claimed) return;
      await reconcileOutboundSms();
      await prisma.scheduledJobClaim.updateMany({
        where: {
          jobKey: "sms.reconcile",
          periodStart: periodBucket,
          workerId,
          completedAt: null,
        },
        data: { completedAt: new Date() },
      });
    }
  },
  { connection }
);

new Worker(
  "orvia.ops",
  async (job) => {
    const workerId = process.env.WORKER_ID ?? `worker-${process.pid}`;
    const periodBucket = new Date(Math.floor(Date.now() / 300_000) * 300_000);

    const run = async (jobKey: string, fn: () => Promise<void>) => {
      const claimed = await claimScheduledJob(jobKey, periodBucket, workerId);
      if (!claimed) return;
      await fn();
      await prisma.scheduledJobClaim.updateMany({
        where: {
          jobKey,
          periodStart: periodBucket,
          workerId,
          completedAt: null,
        },
        data: { completedAt: new Date() },
      });
    };

    if (job.name === "reservation.expire") return run("reservation.expire", expireStaleReservations);
    if (job.name === "catalog.index") return run("catalog.index", indexCatalogFanout);
    if (job.name === "economics.rollup") return run("economics.rollup", economicsRollup);
    if (job.name === "segments.rollups") return run("segments.rollups", segmentRollupsJob);
    if (job.name === "embeddings.sweep") return run("embeddings.sweep", embeddingSweep);
    if (job.name === "connector.poll") return run("connector.poll", pollDutchieConnectorsViaApi);
    if (job.name === "loyalty.reconcile") return run("loyalty.reconcile", reconcileLoyaltyBalances);
  },
  { connection }
);

console.log("Worker started — queues: scheduled, orvia.ops");
