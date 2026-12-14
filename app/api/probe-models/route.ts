/**
 * TEMPORARY diagnostic endpoint (never merged to main).
 * GET /api/_probe?step=list
 * GET /api/_probe?step=text&groq=a,b&gemini=c,d
 * GET /api/_probe?step=vision&gemini=c,d&img=<url>
 */

import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GROQ_BASE = "https://api.groq.com/openai/v1";
const GOOGLE_BASE = "https://generativelanguage.googleapis.com/v1beta";

async function jfetch(url: string, init: RequestInit, timeoutMs = 25000) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    return { ms: Date.now() - t0, status: res.status, body: text, ok: res.ok };
  } catch (e) {
    return {
      ms: Date.now() - t0,
      status: 0,
      body: e instanceof Error ? `${e.name}: ${e.message}` : String(e),
      ok: false,
    };
  }
}

function trim(s: string, n = 300) {
  return s.length > n ? s.slice(0, n) + "…" : s;
}

export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  const step = sp.get("step") ?? "list";

  const groqKey = process.env.GROQ_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (step === "list") {
    const out: Record<string, unknown> = {
      keys: { groq: Boolean(groqKey), gemini: Boolean(geminiKey) },
    };

    if (groqKey) {
      const r = await jfetch(`${GROQ_BASE}/models`, {
        headers: { Authorization: `Bearer ${groqKey}` },
      });
      let ids: string[] = [];
      try {
        const parsed = JSON.parse(r.body) as { data?: { id: string; active?: boolean; context_window?: number }[] };
        ids = (parsed.data ?? []).map((m) => m.id).sort();
      } catch {
        /* ignore */
      }
      out.groq = { status: r.status, ms: r.ms, count: ids.length, ids, raw: ids.length ? undefined : trim(r.body, 400) };
    }

    if (geminiKey) {
      const r = await jfetch(`${GOOGLE_BASE}/models?pageSize=200&key=${geminiKey}`, {});
      let models: { name: string; methods: string[]; input: number | null; output: number | null }[] = [];
      try {
        const parsed = JSON.parse(r.body) as {
          models?: {
            name: string;
            supportedGenerationMethods?: string[];
            inputTokenLimit?: number;
            outputTokenLimit?: number;
          }[];
        };
        models = (parsed.models ?? []).map((m) => ({
          name: m.name.replace(/^models\//, ""),
          methods: m.supportedGenerationMethods ?? [],
          input: m.inputTokenLimit ?? null,
          output: m.outputTokenLimit ?? null,
        }));
      } catch {
        /* ignore */
      }
      out.gemini = {
        status: r.status,
        ms: r.ms,
        count: models.length,
        generateContent: models
          .filter((m) => m.methods.includes("generateContent"))
          .map((m) => `${m.name}${m.input ? ` (in ${m.input})` : ""}`),
        raw: models.length ? undefined : trim(r.body, 400),
      };
    }

    return NextResponse.json(out);
  }

  if (step === "text") {
    const groqModels = (sp.get("groq") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const geminiModels = (sp.get("gemini") ?? "").split(",").map((s) => s.trim()).filter(Boolean);

    const groqResults = await Promise.all(
      groqModels.map(async (model) => {
        const r = await jfetch(`${GROQ_BASE}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [{ role: "user", content: 'Reply with only this JSON: {"ok":true}' }],
            temperature: 0.3,
            max_tokens: 24,
            response_format: { type: "json_object" },
          }),
        });
        let content: string | undefined;
        let err: string | undefined;
        try {
          const p = JSON.parse(r.body) as {
            choices?: { message?: { content?: string } }[];
            error?: { message?: string; code?: string };
          };
          content = p.choices?.[0]?.message?.content;
          if (p.error) err = `${p.error.code ?? ""} ${p.error.message ?? ""}`.trim();
        } catch {
          err = trim(r.body, 200);
        }
        return { model, ms: r.ms, status: r.status, content, err: err ? trim(err, 220) : undefined };
      }),
    );

    const geminiResults = await Promise.all(
      geminiModels.map(async (model) => {
        const r = await jfetch(`${GOOGLE_BASE}/models/${model}:generateContent?key=${geminiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: 'Reply with only this JSON: {"ok":true}' }] }],
            generationConfig: { temperature: 0.3, maxOutputTokens: 32, responseMimeType: "application/json" },
          }),
        });
        let content: string | undefined;
        let err: string | undefined;
        try {
          const p = JSON.parse(r.body) as {
            candidates?: { content?: { parts?: { text?: string }[] } }[];
            error?: { message?: string; status?: string };
          };
          content = p.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("");
          if (p.error) err = `${p.error.status ?? ""} ${p.error.message ?? ""}`.trim();
        } catch {
          err = trim(r.body, 200);
        }
        return { model, ms: r.ms, status: r.status, content, err: err ? trim(err, 220) : undefined };
      }),
    );

    return NextResponse.json({ groq: groqResults, gemini: geminiResults });
  }

  if (step === "vision") {
    const geminiModels = (sp.get("gemini") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const groqModels = (sp.get("groq") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const imgUrl = sp.get("img") ?? "https://pawlabo.com/opengraph-image";

    const imgRes = await fetch(imgUrl, { signal: AbortSignal.timeout(20000) });
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const mime = imgRes.headers.get("content-type")?.split(";")[0] ?? "image/png";
    const b64 = buf.toString("base64");

    const prompt =
      'Look at the photo. Return only JSON: {"species":"cat|dog|other","color":"<one word>","pose":"<3 words>"}';

    const geminiResults = await Promise.all(
      geminiModels.map(async (model) => {
        const r = await jfetch(`${GOOGLE_BASE}/models/${model}:generateContent?key=${geminiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ inlineData: { data: b64, mimeType: mime } }, { text: prompt }],
              },
            ],
            generationConfig: { temperature: 0.6, maxOutputTokens: 700, responseMimeType: "application/json" },
          }),
        }, 45000);
        let content: string | undefined;
        let err: string | undefined;
        let usage: unknown;
        try {
          const p = JSON.parse(r.body) as {
            candidates?: { content?: { parts?: { text?: string }[] } }[];
            usageMetadata?: unknown;
            error?: { message?: string; status?: string };
          };
          content = p.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("");
          usage = p.usageMetadata;
          if (p.error) err = `${p.error.status ?? ""} ${p.error.message ?? ""}`.trim();
        } catch {
          err = trim(r.body, 200);
        }
        return { model, ms: r.ms, status: r.status, content: content && trim(content, 300), usage, err: err ? trim(err, 220) : undefined };
      }),
    );

    const groqResults = await Promise.all(
      groqModels.map(async (model) => {
        const r = await jfetch(`${GROQ_BASE}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: prompt },
                  { type: "image_url", image_url: { url: `data:${mime};base64,${b64}` } },
                ],
              },
            ],
            temperature: 0.6,
            max_tokens: 300,
            response_format: { type: "json_object" },
          }),
        }, 45000);
        let content: string | undefined;
        let err: string | undefined;
        try {
          const p = JSON.parse(r.body) as {
            choices?: { message?: { content?: string } }[];
            error?: { message?: string; code?: string };
          };
          content = p.choices?.[0]?.message?.content;
          if (p.error) err = `${p.error.code ?? ""} ${p.error.message ?? ""}`.trim();
        } catch {
          err = trim(r.body, 200);
        }
        return { model, ms: r.ms, status: r.status, content: content && trim(content, 300), err: err ? trim(err, 220) : undefined };
      }),
    );

    return NextResponse.json({ img: { url: imgUrl, mime, kb: Math.round(buf.length / 1024) }, gemini: geminiResults, groq: groqResults });
  }

  return NextResponse.json({ error: "unknown step" }, { status: 400 });
}
