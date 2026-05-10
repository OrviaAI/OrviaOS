import { NextResponse } from "next/server";

/** Tenant-scoped RAG stub — replace with vector retrieval + tool calls per Engineering Guide. */
export async function POST(req: Request) {
  const body = (await req.json()) as { message?: string; tenantId?: string };
  if (!body.tenantId) {
    return NextResponse.json({ error: "tenantId required" }, { status: 400 });
  }

  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    return NextResponse.json({
      reply:
        "AI offline (set OPENAI_API_KEY). Tenant-scoped RAG will filter retrieval by tenant_id.",
    });
  }

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_CHAT_MODEL ?? "gpt-4o-2024-08-06",
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "You are a compliant cannabis retail assistant. Do not give medical dosing instructions. Cite only allowed SKU IDs from context when provided.",
        },
        { role: "user", content: body.message ?? "" },
      ],
    }),
  });

  if (!res.ok) {
    return NextResponse.json({ error: "openai_error" }, { status: 502 });
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const reply = data.choices?.[0]?.message?.content ?? "";
  return NextResponse.json({ reply, tenantId: body.tenantId });
}
