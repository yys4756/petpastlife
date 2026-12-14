import { NextRequest, NextResponse } from "next/server";
import Groq from "groq-sdk";
import { GoogleGenAI, Type } from "@google/genai";

export const maxDuration = 30;

/**
 * 모델 선택 (2026-12-14 실제 키로 검증)
 *  · Gemini 3.5 Flash Lite : 텍스트 1.1s, JSON 9필드 정상 — 기본 모델
 *  · Gemini 3.1 Flash Lite : 텍스트 2.0s — 1차 폴백
 *  · Groq gpt-oss-20b      : 이 Groq 조직에서 모든 모델이 차단(403)되어 있어 마지막 시도용
 *                            (console.groq.com/settings/limits 에서 허용하면 자동으로 살아난다)
 *  · llama-3.3-70b-versatile 은 Groq에서 사라져 404 model_not_found 가 났다.
 */
const GEMINI_PRIMARY  = "gemini-3.5-flash-lite";
const GEMINI_FALLBACK = "gemini-3.1-flash-lite";
const GROQ_FALLBACK   = "openai/gpt-oss-20b";

/** 모델 한 번 호출에 주는 시간. 넘기면 다음 모델로 넘어간다. */
const ATTEMPT_TIMEOUT_MS = 12000;
/** 이 엔드포인트 전체 예산. 넘으면 504 대신 깔끔한 503 을 돌려준다. */
const TOTAL_BUDGET_MS = 26000;

const ZODIAC = [
  { sign: "Capricorn",  start: [12, 22], end: [1, 19]  },
  { sign: "Aquarius",   start: [1, 20],  end: [2, 18]  },
  { sign: "Pisces",     start: [2, 19],  end: [3, 20]  },
  { sign: "Aries",      start: [3, 21],  end: [4, 19]  },
  { sign: "Taurus",     start: [4, 20],  end: [5, 20]  },
  { sign: "Gemini",     start: [5, 21],  end: [6, 20]  },
  { sign: "Cancer",     start: [6, 21],  end: [7, 22]  },
  { sign: "Leo",        start: [7, 23],  end: [8, 22]  },
  { sign: "Virgo",      start: [8, 23],  end: [9, 22]  },
  { sign: "Libra",      start: [9, 23],  end: [10, 22] },
  { sign: "Scorpio",    start: [10, 23], end: [11, 21] },
  { sign: "Sagittarius",start: [11, 22], end: [12, 21] },
];

const HOROSCOPE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    zodiac_sign: { type: Type.STRING },
    element: { type: Type.STRING, enum: ["Fire", "Earth", "Air", "Water"] },
    today_summary: { type: Type.STRING },
    energy: { type: Type.STRING },
    love: { type: Type.STRING },
    fortune: { type: Type.STRING },
    lucky_item: { type: Type.STRING },
    lucky_number: { type: Type.INTEGER },
    advice: { type: Type.STRING },
  },
  required: [
    "zodiac_sign",
    "element",
    "today_summary",
    "energy",
    "love",
    "fortune",
    "lucky_item",
    "lucky_number",
    "advice",
  ],
};

function getZodiac(month: number, day: number): string {
  for (const z of ZODIAC) {
    const [sm, sd] = z.start;
    const [em, ed] = z.end;
    if (sm > em) {
      if ((month === sm && day >= sd) || (month === em && day <= ed)) return z.sign;
    } else {
      if ((month === sm && day >= sd) || (month === em && day <= ed) ||
          (month > sm && month < em)) return z.sign;
    }
  }
  return "Capricorn";
}

function buildPrompt(name: string, species: string, zodiac: string, today: string): string {
  return `You are a fun, whimsical pet astrologer. Generate a daily horoscope for a ${species} named ${name}, born under the sign of ${zodiac}. Today is ${today}.

The horoscope must be playful, pet-specific (use pet behaviors like napping, chasing, treats, cuddles), and entertaining. Never be negative — always end on a hopeful or funny note.

Rules:
- zodiac_sign must be exactly "${zodiac}" and element must be one of Fire, Earth, Air, Water.
- Each text field is one sentence (advice is short and funny).
- Write any percentage with a % sign attached to the number (e.g. "a 100% chance"), never a bare number.
- lucky_item is a household object or a treat. lucky_number is a whole number from 1 to 99.

Respond ONLY with valid JSON matching this exact structure:
{
  "zodiac_sign": "${zodiac}",
  "element": "<Fire|Earth|Air|Water>",
  "today_summary": "<1 fun sentence summarizing the day>",
  "energy": "<1 sentence about their energy/activity level today>",
  "love": "<1 sentence about bond with humans or other pets>",
  "fortune": "<1 sentence about food, treats, or luck>",
  "lucky_item": "<a household object or treat>",
  "lucky_number": <a number 1-99>,
  "advice": "<1 short funny piece of advice for the pet>"
}`;
}

/** 남은 전체 예산 안에서 한 번 호출하고, 시간을 넘기면 중단한다. */
async function withDeadline<T>(fn: (signal: AbortSignal) => Promise<T>, budgetMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function viaGemini(
  ai: GoogleGenAI,
  model: string,
  prompt: string,
  budgetMs: number,
): Promise<string> {
  const response = await withDeadline(
    (signal) =>
      ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          temperature: 0.9,
          maxOutputTokens: 500,
          responseMimeType: "application/json",
          responseSchema: HOROSCOPE_SCHEMA,
          abortSignal: signal,
        },
      }),
    budgetMs,
  );
  return response.text ?? "";
}

async function viaGroq(
  apiKey: string,
  model: string,
  prompt: string,
  budgetMs: number,
): Promise<string> {
  const groq = new Groq({ apiKey });
  const completion = await withDeadline(
    (signal) =>
      groq.chat.completions.create(
        {
          model,
          messages: [{ role: "user", content: prompt }],
          temperature: 0.9,
          max_tokens: 500,
          response_format: { type: "json_object" },
        },
        { signal },
      ),
    budgetMs,
  );
  return completion.choices[0]?.message?.content ?? "";
}

export async function POST(req: NextRequest) {
  const started = Date.now();

  try {
    const body = await req.json();
    const name    = (body.name as string | undefined)?.trim();
    const species = (body.species as string | undefined)?.trim();
    const month   = Number(body.month);
    const day     = Number(body.day);

    if (!name || !species || !month || !day || month < 1 || month > 12 || day < 1 || day > 31) {
      return NextResponse.json({ error: "name, species, month, and day are required." }, { status: 400 });
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    const groqKey   = process.env.GROQ_API_KEY;
    if (!geminiKey && !groqKey) {
      return NextResponse.json({ error: "Server misconfigured." }, { status: 500 });
    }

    const zodiac = getZodiac(month, day);
    const today  = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const prompt = buildPrompt(name, species, zodiac, today);

    const gemini = geminiKey ? new GoogleGenAI({ apiKey: geminiKey }) : null;

    const attempts: { label: string; run: (budgetMs: number) => Promise<string> }[] = [];
    if (gemini) {
      attempts.push({ label: GEMINI_PRIMARY,  run: (b) => viaGemini(gemini, GEMINI_PRIMARY, prompt, b) });
      attempts.push({ label: GEMINI_FALLBACK, run: (b) => viaGemini(gemini, GEMINI_FALLBACK, prompt, b) });
    }
    if (groqKey) {
      attempts.push({ label: GROQ_FALLBACK, run: (b) => viaGroq(groqKey, GROQ_FALLBACK, prompt, b) });
    }

    let data: Record<string, unknown> | null = null;
    let lastError = "All models failed";

    for (const attempt of attempts) {
      const remaining = TOTAL_BUDGET_MS - (Date.now() - started);
      if (remaining < 3000) break;
      try {
        const raw = await attempt.run(Math.min(ATTEMPT_TIMEOUT_MS, remaining));
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object" || !parsed.today_summary) {
          throw new Error("incomplete JSON");
        }
        data = parsed;
        console.log(`[horoscope] OK ${Date.now() - started}ms via ${attempt.label}`);
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = `[${attempt.label}] ${msg}`;
        console.error(`[horoscope] ${lastError}`);
      }
    }

    if (!data) {
      return NextResponse.json(
        { error: "The AI service is busy right now. Please try again in a moment." },
        { status: 503 },
      );
    }

    // 스키마가 보장하지만, 방어적으로 별자리/원소를 바로잡는다.
    data.zodiac_sign = zodiac;
    if (typeof data.lucky_number !== "number") {
      const n = Number(data.lucky_number);
      data.lucky_number = Number.isFinite(n) ? n : 7;
    }

    return NextResponse.json({ result: data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: `Generation failed: ${msg}` }, { status: 500 });
  }
}
