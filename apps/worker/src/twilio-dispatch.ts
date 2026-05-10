import { prisma } from "@orvia/db";
import { decryptEnvelopeUtf8, loadDataDekFromEnv } from "@orvia/shared";

export async function dispatchPendingTwilioSms(): Promise<{ sent: number }> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) {
    return { sent: 0 };
  }

  const dek = loadDataDekFromEnv();
  if (!dek) {
    console.warn("[sms.dispatch] ORVIA_DATA_DEK_BASE64 unset — cannot decrypt SMS bodies");
    return { sent: 0 };
  }

  const pending = await prisma.outboundMessage.findMany({
    where: { status: "pending_send" },
    take: 25,
    orderBy: { createdAt: "asc" },
  });

  let sent = 0;
  for (const row of pending) {
    if (!row.bodyEnvelope) {
      await prisma.outboundMessage.update({
        where: { id: row.id },
        data: {
          status: "failed",
          errorCode: "missing_body_envelope",
          errorDetail:
            "Cannot dispatch without ORVIA_DATA_DEK_BASE64 — body was not encrypted at enqueue time.",
        },
      });
      continue;
    }
    let body: string;
    try {
      body = decryptEnvelopeUtf8(row.bodyEnvelope, dek);
    } catch {
      continue;
    }

    const auth = Buffer.from(`${sid}:${token}`).toString("base64");
    const params = new URLSearchParams({
      To: row.toE164,
      From: from,
      Body: body,
    });

    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      }
    );

    const json = (await res.json()) as { sid?: string; error_message?: string };

    if (!res.ok) {
      await prisma.outboundMessage.update({
        where: { id: row.id },
        data: {
          status: "failed",
          errorDetail: json.error_message ?? `http_${res.status}`,
        },
      });
      continue;
    }

    await prisma.outboundMessage.update({
      where: { id: row.id },
      data: {
        status: "submitted",
        twilioMessageSid: json.sid,
        twilioAccountSid: sid,
        submittedAt: new Date(),
      },
    });
    sent++;
  }

  return { sent };
}
