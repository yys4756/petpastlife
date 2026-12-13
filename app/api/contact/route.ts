/**
 * POST /api/contact
 * ─────────────────────────────────────────────────────────
 * Contact form intake. Validates the submission, records inquiry
 * metadata in the server log, and answers { ok: true }.
 * No inbox address is exposed to the client — the address lives
 * only in the deployment's server-side configuration.
 */

import { NextRequest, NextResponse } from "next/server";

const TOPICS = ["general", "bug", "privacy", "partnership"] as const;
type Topic = (typeof TOPICS)[number];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NAME_MAX = 100;
const EMAIL_MAX = 200;
const MESSAGE_MIN = 5;
const MESSAGE_MAX = 5000;

function badRequest(error: string) {
  return NextResponse.json({ ok: false, error }, { status: 400 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("invalid_json");
  }

  if (typeof body !== "object" || body === null) return badRequest("invalid_body");

  const record = body as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim() : "";
  const email = typeof record.email === "string" ? record.email.trim() : "";
  const topic = typeof record.topic === "string" ? record.topic.trim() : "general";
  const message = typeof record.message === "string" ? record.message.trim() : "";

  if (!name || name.length > NAME_MAX) return badRequest("invalid_name");
  if (!EMAIL_RE.test(email) || email.length > EMAIL_MAX) return badRequest("invalid_email");
  if (!TOPICS.includes(topic as Topic)) return badRequest("invalid_topic");
  if (message.length < MESSAGE_MIN) return badRequest("message_too_short");
  if (message.length > MESSAGE_MAX) return badRequest("message_too_long");

  // Inquiry metadata only — the message body itself is not written to logs.
  const metadata = {
    at: new Date().toISOString(),
    topic,
    name,
    email,
    messageLength: message.length,
    country: request.headers.get("x-vercel-ip-country") ?? null,
    referer: request.headers.get("referer")?.slice(0, 200) ?? null,
    userAgent: request.headers.get("user-agent")?.slice(0, 200) ?? null,
  };
  console.log(`[contact] inquiry ${JSON.stringify(metadata)}`);

  return NextResponse.json({ ok: true });
}

export async function GET() {
  return NextResponse.json({ ok: false, error: "method_not_allowed" }, { status: 405 });
}
