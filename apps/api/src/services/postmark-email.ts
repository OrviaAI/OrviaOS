/** Postmark transactional send — requires POSTMARK_SERVER_TOKEN and POSTMARK_FROM_EMAIL. */
export async function sendPostmarkTransactional(input: {
  to: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
}): Promise<{ ok: boolean; message?: string; errorCode?: string }> {
  const token = process.env.POSTMARK_SERVER_TOKEN;
  const from = process.env.POSTMARK_FROM_EMAIL;
  if (!token || !from) {
    return { ok: false, errorCode: "postmark_not_configured" };
  }

  const res = await fetch("https://api.postmarkapp.com/email", {
    method: "POST",
    headers: {
      "X-Postmark-Server-Token": token,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      From: from,
      To: input.to,
      Subject: input.subject,
      HtmlBody: input.htmlBody,
      TextBody:
        input.textBody ??
        input.htmlBody.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
      MessageStream: "outbound",
    }),
  });

  const json = (await res.json()) as { Message?: string; ErrorCode?: number };
  if (!res.ok) {
    return {
      ok: false,
      errorCode: `postmark_${json.ErrorCode ?? res.status}`,
      message: JSON.stringify(json),
    };
  }
  return { ok: true, message: json.Message };
}
