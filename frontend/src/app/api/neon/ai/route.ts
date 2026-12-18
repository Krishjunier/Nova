import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const baseUrl = process.env.NEON_AI_GATEWAY_BASE_URL;
  const token = process.env.NEON_AI_GATEWAY_TOKEN;
  if (!baseUrl || !token) {
    return NextResponse.json(
      { error: "Missing NEON_AI_GATEWAY_BASE_URL or NEON_AI_GATEWAY_TOKEN" },
      { status: 500 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const model = typeof body?.model === "string" ? body.model : "gpt-5-mini";
  const messages = Array.isArray(body?.messages)
    ? body.messages
    : [{ role: "user", content: "Reply with OK." }];

  const upstream = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, messages }),
    cache: "no-store",
  });

  const data = await upstream.json().catch(() => ({ status: upstream.status }));
  return NextResponse.json(data, { status: upstream.status });
}
