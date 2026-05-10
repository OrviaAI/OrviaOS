import type { FastifyPluginAsync } from "fastify";
import type { OutboundMessageStatus } from "@prisma/client";
import { prisma } from "@orvia/db";

function mapTwilioToStatus(s: string | undefined): OutboundMessageStatus {
  const v = (s ?? "").toLowerCase();
  if (v === "delivered") return "delivered";
  if (v === "failed" || v === "undelivered") return "failed";
  return "submitted";
}

/** Twilio SMS status callback — updates OutboundMessage rows (no auth; validate host allowlist in prod). */
export const webhookTwilioRoutes: FastifyPluginAsync = async (app) => {
  app.post("/webhooks/twilio/sms-status", async (req, reply) => {
    const body = req.body as Record<string, string | undefined>;
    const sid = body.MessageSid ?? body.SmsSid;
    const status = body.MessageStatus ?? body.SmsStatus;
    if (!sid || typeof sid !== "string") {
      return reply.code(400).send({ error: "missing_message_sid" });
    }

    await prisma.outboundMessage.updateMany({
      where: { twilioMessageSid: sid },
      data: {
        status: mapTwilioToStatus(typeof status === "string" ? status : undefined),
        errorCode: typeof body.ErrorCode === "string" ? body.ErrorCode : undefined,
        errorDetail:
          typeof body.ErrorMessage === "string" ? body.ErrorMessage : undefined,
      },
    });

    return { ok: true };
  });
};
