import { prisma } from "@orvia/db";
import { $Enums } from "@prisma/client";
import { encryptEnvelopeUtf8, loadDataDekFromEnv } from "@orvia/shared";

const SMS_IDEMP_TTL_H = 24;

/** §N.4 — create pending row + idempotency record before Twilio POST (Twilio call wired in production). */
export async function enqueueOutboundSms(input: {
  tenantId: string;
  toE164: string;
  body: string;
  idempotencyKey: string;
}): Promise<{ outboundId: string }> {
  const bodyHash = await hashBody(input.body);
  const dek = loadDataDekFromEnv();
  const bodyEnvelope = dek ? encryptEnvelopeUtf8(input.body, dek) : null;
  const expiresAt = new Date(Date.now() + SMS_IDEMP_TTL_H * 3600 * 1000);

  return prisma.$transaction(async (tx) => {
    await tx.idempotencyKey.upsert({
      where: {
        tenantId_scope_idempotencyKey: {
          tenantId: input.tenantId,
          scope: $Enums.IdempotencyScope.twilio_sms,
          idempotencyKey: input.idempotencyKey,
        },
      },
      create: {
        tenantId: input.tenantId,
        scope: $Enums.IdempotencyScope.twilio_sms,
        idempotencyKey: input.idempotencyKey,
        requestHash: bodyHash,
        expiresAt,
      },
      update: {},
    });

    const row = await tx.outboundMessage.create({
      data: {
        tenantId: input.tenantId,
        status: "pending_send",
        toE164: input.toE164,
        bodyHash,
        bodyEnvelope,
        idempotencyKey: input.idempotencyKey,
      },
    });

    return { outboundId: row.id };
  });
}

async function hashBody(body: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(body, "utf8").digest("hex");
}
