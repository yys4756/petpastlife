/**
 * POST /api/past-life
 * ─────────────────────────────────────────────────────────
 * 펫 사진 + 이름 + 성별 → Gemini 3.5 Flash Lite → 구조화 JSON (8 필드)
 *
 * 모델 선택 (2026-12-14 실제 키로 검증, 208KB 사진 기준)
 *  · gemini-3.5-flash-lite : 2.2s, 8필드 JSON 정상 — 기본
 *  · gemini-3.1-flash-lite : 3.2s, 8필드 JSON 정상 — 1차 폴백
 *  · gemini-3.5-flash      : 8.4s (thinking 토큰 사용) — 마지막 폴백
 *  · gemma-4-31b-it        : 22s에 JSON 모드도 지키지 않음 → 60s 504의 주범이라 제외
 *  · gemma-4-26b-a4b-it    : 503 high demand, 429 잦음 → 제외
 *  · gemini-2.5-flash(-lite): 신규 사용자에게 404 ("no longer available to new users")
 */

import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";

const MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"] as const;
const MAX_BYTES = 10 * 1024 * 1024;

/** 모델 한 번 호출에 주는 시간 */
const ATTEMPT_TIMEOUT_MS = 20000;
/** 이 엔드포인트 전체 예산 (maxDuration 60s 안에서 여유를 남긴다) */
const TOTAL_BUDGET_MS = 52000;

export const maxDuration = 60;

// ────────────────────────────────────────────────────────
// 8 필드 스키마 (10 → 8: signature_trait, ending 제거)
// ────────────────────────────────────────────────────────
const PAST_LIFE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    character_name: {
      type: Type.STRING,
      description:
        "Name with honorific only (e.g., 'Captain Alistair Thorne'). NO role/profession here.",
    },
    title: {
      type: Type.STRING,
      description:
        "Role/profession only (e.g., 'Royal Navy Commodore'). One short phrase.",
    },
    years: { type: Type.STRING, description: "Birth–Death year (e.g., '1792–1838')" },
    location: { type: Type.STRING, description: "Specific city/region" },
    story: {
      type: Type.STRING,
      description:
        "EXACTLY 3 short sentences: (a) what they did, (b) one defining moment, (c) how their life ended — peacefully or dramatically, never sad.",
    },
    echoes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          photo_detail: { type: Type.STRING },
          past_parallel: { type: Type.STRING },
        },
        required: ["photo_detail", "past_parallel"],
      },
      minItems: 2,
      maxItems: 2,
    },
    share_line: {
      type: Type.STRING,
      description: "One shareable line, max 15 words.",
    },
    hashtags: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      minItems: 3,
      maxItems: 3,
    },
  },
  required: [
    "character_name",
    "title",
    "years",
    "location",
    "story",
    "echoes",
    "share_line",
    "hashtags",
  ],
};

const GENDER_MAP: Record<string, string> = {
  boy: "Male",
  girl: "Female",
  unknown: "Determine from the photo",
};

const PERSONALITY_MAP: Record<string, string> = {
  energetic: "Energetic and playful",
  calm:      "Calm and gentle",
  timid:     "Timid and cautious",
  bold:      "Bold and fearless",
};

function buildPrompt(name: string, gender: string, personality: string | null): string {
  const genderText = GENDER_MAP[gender] ?? "Determine from the photo";
  const personalityLine = personality
    ? `  Personality: ${PERSONALITY_MAP[personality] ?? personality}`
    : "";

  return `You are an AI past-life regression specialist for pets. Read the attached photo carefully — breed, posture, expression, gaze, lighting, surroundings. Use what you see to anchor the past life.

Generate a past life for the pet below.

PET DETAILS
  Name: ${name}
  Gender: ${genderText}${personalityLine ? "\n" + personalityLine : ""}

CONTENT RULES
1. BE SPECIFIC. Invent a named character with exact years, a specific city/region, a concrete profession, and one defining historical event. "Constance Beaufort" / "Perfumer of Marseille" beats "a wealthy lady".
2. Match the character's gender as stated above. If "Determine from the photo," use visual cues to decide.
3. character_name = name + honorific ONLY (e.g., "Captain Alistair Thorne"). title = role/profession ONLY (e.g., "Royal Navy Commodore"). DO NOT repeat the role in both fields.
4. The story is EXACTLY 3 sentences: (a) what they did, (b) one defining moment, (c) how their life ended — peacefully or dramatically, never sad or gruesome.
5. The 'echoes' must tie two specific visible photo details to past-life parallels.
6. Hashtags: exactly 3, no '#' prefix.
7. Pick whatever era fits the photo best.
8. PROOFREAD every field: no duplicated words, no typos, no awkward phrases. Each field must be a complete, grammatical sentence.`;
}

/** 일시 장애(429/500/503/시간 초과)만 한 번 더 시도한다. */
function isRetryable(msg: string): boolean {
  return (
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("500") ||
    msg.includes("INTERNAL") ||
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("DEADLINE_EXCEEDED") ||
    msg.includes("aborted") ||
    msg.includes("timeout")
  );
}

type RequestConfig = {
  model: string;
  contents: unknown;
  config: Record<string, unknown>;
};

async function generateOnce(
  ai: GoogleGenAI,
  requestConfig: RequestConfig,
  budgetMs: number,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  try {
    return await ai.models.generateContent({
      ...requestConfig,
      config: { ...requestConfig.config, abortSignal: controller.signal },
    } as Parameters<typeof ai.models.generateContent>[0]);
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: NextRequest) {
  const t0 = Date.now();

  try {
    const formData = await req.formData();
    const photo = formData.get("photo") as File | null;
    const name = (formData.get("name") as string | null)?.trim();
    const gender = formData.get("gender") as string | null;
    const personality = (formData.get("personality") as string | null) || null;

    if (!photo || !name || !gender) {
      return NextResponse.json(
        { error: "Photo, name, and gender are all required." },
        { status: 400 },
      );
    }
    if (!photo.type.startsWith("image/")) {
      return NextResponse.json({ error: "Invalid file type." }, { status: 400 });
    }
    if (photo.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "Image too large (max 10MB)." },
        { status: 400 },
      );
    }
    if (!(gender in GENDER_MAP)) {
      return NextResponse.json({ error: "Invalid gender." }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error("[past-life] GEMINI_API_KEY not set");
      return NextResponse.json(
        { error: "Server misconfigured." },
        { status: 500 },
      );
    }

    const bytes = await photo.arrayBuffer();
    const base64 = Buffer.from(bytes).toString("base64");

    const ai = new GoogleGenAI({ apiKey });
    const prompt = buildPrompt(name, gender, personality);

    const requestConfig = (model: string): RequestConfig => ({
      model,
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { data: base64, mimeType: photo.type } },
            { text: prompt },
          ],
        },
      ],
      config: {
        temperature: 0.95,
        maxOutputTokens: 1000,
        responseMimeType: "application/json",
        responseSchema: PAST_LIFE_SCHEMA,
      },
    });

    let data: Record<string, unknown> | null = null;
    let lastError = "All models failed";

    for (const model of MODELS) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const remaining = TOTAL_BUDGET_MS - (Date.now() - t0);
        if (remaining < 4000) break;

        try {
          const response = await generateOnce(
            ai,
            requestConfig(model),
            Math.min(ATTEMPT_TIMEOUT_MS, remaining),
          );
          const rawText = response.text ?? "";
          const parsed = JSON.parse(rawText) as Record<string, unknown>;
          if (
            !parsed ||
            typeof parsed.character_name !== "string" ||
            !Array.isArray(parsed.echoes) ||
            !Array.isArray(parsed.hashtags)
          ) {
            throw new Error("incomplete JSON");
          }
          data = parsed;
          console.log(`[past-life] OK ${Date.now() - t0}ms ${model} ${data.character_name}`);
          break;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          lastError = `[${model} #${attempt + 1}] ${msg.slice(0, 160)}`;
          console.error(`[past-life] ${lastError}`);
          if (!isRetryable(msg)) break; // 형식 오류·권한 오류는 다음 모델로
          if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
        }
      }
      if (data) break;
    }

    if (!data) {
      console.error(`[past-life] FAIL ${Date.now() - t0}ms ${lastError}`);
      return NextResponse.json(
        { error: "The AI service is busy right now. Please try again in a moment." },
        { status: 503 },
      );
    }

    return NextResponse.json({ result: data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    console.error(`[past-life] FAIL ${Date.now() - t0}ms`, msg);
    return NextResponse.json(
      { error: `Generation failed: ${msg}` },
      { status: 500 },
    );
  }
}
