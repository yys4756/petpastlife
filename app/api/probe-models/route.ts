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

  if (step === "expr") {
    // full past-life request shape (8-field schema) against real models
    const models = (sp.get("gemini") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const imgUrl = sp.get("img") ?? "https://pawlabo.com/opengraph-image";
    const imgRes = await fetch(imgUrl, { signal: AbortSignal.timeout(20000) });
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const mime = imgRes.headers.get("content-type")?.split(";")[0] ?? "image/png";
    const b64 = buf.toString("base64");

    const schema = {
      type: "OBJECT",
      properties: {
        character_name: { type: "STRING" },
        title: { type: "STRING" },
        years: { type: "STRING" },
        location: { type: "STRING" },
        story: { type: "STRING" },
        echoes: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: { photo_detail: { type: "STRING" }, past_parallel: { type: "STRING" } },
            required: ["photo_detail", "past_parallel"],
          },
          minItems: 2,
          maxItems: 2,
        },
        share_line: { type: "STRING" },
        hashtags: { type: "ARRAY", items: { type: "STRING" }, minItems: 3, maxItems: 3 },
      },
      required: ["character_name", "title", "years", "location", "story", "echoes", "share_line", "hashtags"],
    };

    const prompt =
      "You are an AI past-life regression specialist for pets. Read the attached photo carefully — breed, posture, expression, gaze, lighting, surroundings.\n\nGenerate a past life for the pet below.\n\nPET DETAILS\n  Name: Mochi\n  Gender: Female\n  Personality: Calm and gentle\n\nCONTENT RULES\n1. BE SPECIFIC. Invent a named character with exact years, a specific city/region, a concrete profession, and one defining historical event.\n2. The story is EXACTLY 3 sentences.\n3. Hashtags: exactly 3, no '#' prefix.\n4. PROOFREAD every field.";

    const out = [];
    for (const model of models) {
      const r = await jfetch(
        `${GOOGLE_BASE}/models/${model}:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ inlineData: { data: b64, mimeType: mime } }, { text: prompt }] }],
            config: undefined,
            generationConfig: {
              temperature: 0.95,
              maxOutputTokens: 1000,
              responseMimeType: "application/json",
              responseSchema: schema,
            },
          }),
        },
        30000,
      );
      let parsed: Record<string, unknown> | undefined;
      let err: string | undefined;
      let text = "";
      try {
        const p = JSON.parse(r.body) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
          error?: { message?: string; status?: string };
          usageMetadata?: unknown;
        };
        text = p.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("") ?? "";
        if (p.error) err = `${p.error.status ?? ""} ${p.error.message ?? ""}`.trim();
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch (e) {
        err = err ?? `parse: ${e instanceof Error ? e.message : String(e)}`;
      }
      const echoes = parsed?.echoes;
      out.push({
        model,
        ms: r.ms,
        status: r.status,
        valid: Boolean(parsed),
        keys: parsed ? Object.keys(parsed) : undefined,
        echoCount: Array.isArray(echoes) ? echoes.length : undefined,
        hashtags: Array.isArray(parsed?.hashtags) ? (parsed?.hashtags as string[]).length : undefined,
        storySentences: typeof parsed?.story === "string" ? (parsed?.story as string).split(/\.\s|\.$/).filter(Boolean).length : undefined,
        character: parsed?.character_name,
        raw: parsed ? undefined : trim(text || r.body, 400),
        err: err ? trim(err, 260) : undefined,
      });
    }
    return NextResponse.json({ img: { url: imgUrl, kb: Math.round(buf.length / 1024) }, results: out });
  }

  if (step === "horo") {
    const models = (sp.get("gemini") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const prompt = `You are a fun, whimsical pet astrologer. Generate a daily horoscope for a cat named Mochi, born under the sign of Pisces. Today is Sunday, December 14, 2026.

The horoscope must be playful, pet-specific (use pet behaviors like napping, chasing, treats, cuddles), and entertaining. Never be negative — always end on a hopeful or funny note.

Respond ONLY with valid JSON matching this exact structure:
{
  "zodiac_sign": "Pisces",
  "element": "<Fire|Earth|Air|Water>",
  "today_summary": "<1 fun sentence summarizing the day>",
  "energy": "<1 sentence about their energy/activity level today>",
  "love": "<1 sentence about bond with humans or other pets>",
  "fortune": "<1 sentence about food, treats, or luck>",
  "lucky_item": "<a household object or treat>",
  "lucky_number": <a number 1-99>,
  "advice": "<1 short funny piece of advice for the pet>"
}`;
    const out = [];
    for (const model of models) {
      const r = await jfetch(
        `${GOOGLE_BASE}/models/${model}:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.9,
              maxOutputTokens: 500,
              responseMimeType: "application/json",
            },
          }),
        },
        30000,
      );
      let parsed: Record<string, unknown> | undefined;
      let err: string | undefined;
      let text = "";
      try {
        const p = JSON.parse(r.body) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
          error?: { message?: string; status?: string };
        };
        text = p.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("") ?? "";
        if (p.error) err = `${p.error.status ?? ""} ${p.error.message ?? ""}`.trim();
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch (e) {
        err = err ?? `parse: ${e instanceof Error ? e.message : String(e)}`;
      }
      out.push({
        model,
        ms: r.ms,
        status: r.status,
        valid: Boolean(parsed),
        sign: parsed?.zodiac_sign,
        luckyNumber: parsed?.lucky_number,
        keys: parsed ? Object.keys(parsed).length : undefined,
        raw: parsed ? trim(text, 200) : trim(text || r.body, 400),
        err: err ? trim(err, 260) : undefined,
      });
    }
    return NextResponse.json({ results: out });
  }

  return NextResponse.json({ error: "unknown step" }, { status: 400 });
}
