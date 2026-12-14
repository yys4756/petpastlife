/**
 * POST /api/compatibility
 * ─────────────────────────────────────────────────────────
 * 주인 + 반려동물 → 궁합 점수(결정론적) + AI가 쓴 케미 이야기
 *
 * 설계
 *  · 점수는 서버에서 결정론적으로 계산한다 (같은 입력 → 같은 점수).
 *  · AI(Gemini 3.5 Flash Lite)는 그 점수를 설명하는 글만 쓴다. 점수를 바꾸지 않는다.
 *  · AI가 실패해도 결과는 항상 나온다 — 결정론적 폴백 문구로 응답.
 */

import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";

export const maxDuration = 60;

/** AI가 느릴 때 사용자를 기다리게 하지 않기 위한 응답 상한 (모델별 10초) */
const AI_DEADLINE_MS = 20000;

/**
 * 2026-12-14 실제 키로 검증: 두 모델 모두 JSON 스키마를 지키고 빠르다.
 * gemma-4-* 는 20초 이상 + JSON 모드 미준수라 교체했다.
 */
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"] as const;

type Element = "Fire" | "Earth" | "Air" | "Water";
type Tier = "soulmate" | "inseparable" | "bestFriends" | "growing" | "chaotic";

// ─── 원소 ───────────────────────────────────────────────
const ZODIAC: { sign: string; element: Element; start: [number, number]; end: [number, number] }[] = [
  { sign: "Capricorn", element: "Earth", start: [12, 22], end: [1, 19] },
  { sign: "Aquarius", element: "Air", start: [1, 20], end: [2, 18] },
  { sign: "Pisces", element: "Water", start: [2, 19], end: [3, 20] },
  { sign: "Aries", element: "Fire", start: [3, 21], end: [4, 19] },
  { sign: "Taurus", element: "Earth", start: [4, 20], end: [5, 20] },
  { sign: "Gemini", element: "Air", start: [5, 21], end: [6, 20] },
  { sign: "Cancer", element: "Water", start: [6, 21], end: [7, 22] },
  { sign: "Leo", element: "Fire", start: [7, 23], end: [8, 22] },
  { sign: "Virgo", element: "Earth", start: [8, 23], end: [9, 22] },
  { sign: "Libra", element: "Air", start: [9, 23], end: [10, 22] },
  { sign: "Scorpio", element: "Water", start: [10, 23], end: [11, 21] },
  { sign: "Sagittarius", element: "Fire", start: [11, 22], end: [12, 21] },
];

function signOf(month: number, day: number): { sign: string; element: Element } {
  for (const z of ZODIAC) {
    const [sm, sd] = z.start;
    const [em, ed] = z.end;
    const hit =
      sm > em
        ? (month === sm && day >= sd) || (month === em && day <= ed)
        : (month === sm && day >= sd) ||
          (month === em && day <= ed) ||
          (month > sm && month < em);
    if (hit) return { sign: z.sign, element: z.element };
  }
  return { sign: "Capricorn", element: "Earth" };
}

const SPECIES: Record<string, { label: string; element: Element }> = {
  cat: { label: "cat", element: "Water" },
  dog: { label: "dog", element: "Earth" },
  rabbit: { label: "rabbit", element: "Earth" },
  bird: { label: "bird", element: "Air" },
  hamster: { label: "hamster", element: "Earth" },
  guinea_pig: { label: "guinea pig", element: "Earth" },
  other: { label: "pet", element: "Air" },
};

const VIBES = ["cozy", "adventure", "social", "planner", "dreamer", "busy"] as const;
type Vibe = (typeof VIBES)[number];

const VIBE_LABEL: Record<Vibe, string> = {
  cozy: "homebody",
  adventure: "adventurer",
  social: "social butterfly",
  planner: "planner",
  dreamer: "dreamer",
  busy: "always busy",
};

const PERSONALITIES = ["energetic", "calm", "timid", "bold"] as const;
type Personality = (typeof PERSONALITIES)[number];

// ─── 점수 ───────────────────────────────────────────────
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 원소 궁합 — 재미용 규칙 */
function elementScore(a: Element, b: Element): number {
  if (a === b) return 3;
  const pair = [a, b].sort().join("+");
  if (pair === "Air+Fire" || pair === "Earth+Water") return 4;
  if (pair === "Fire+Water") return -4;
  if (pair === "Air+Earth") return -3;
  return 1;
}

function tierOf(score: number): Tier {
  if (score >= 95) return "soulmate";
  if (score >= 86) return "inseparable";
  if (score >= 75) return "bestFriends";
  if (score >= 65) return "growing";
  return "chaotic";
}

const TIER_LABEL: Record<Tier, string> = {
  soulmate: "Soulmate level",
  inseparable: "Inseparable",
  bestFriends: "Best friends",
  growing: "Still learning each other",
  chaotic: "Chaotic duo",
};

function computeScore(input: {
  ownerName: string;
  petName: string;
  species: string;
  month: number | null;
  day: number | null;
  vibe: Vibe | null;
  personality: Personality | null;
}): { score: number; ownerSign: string | null; ownerElement: Element | null; petElement: Element } {
  const seed = [
    input.ownerName.toLowerCase(),
    input.petName.toLowerCase(),
    input.species,
    input.month ?? 0,
    input.day ?? 0,
    input.vibe ?? "",
    input.personality ?? "",
  ].join("|");

  let score = 56 + (hashStr(seed) % 39); // 56–94

  const petElement = SPECIES[input.species]?.element ?? "Air";
  let ownerSign: string | null = null;
  let ownerElement: Element | null = null;

  if (input.month && input.day) {
    const z = signOf(input.month, input.day);
    ownerSign = z.sign;
    ownerElement = z.element;
    score += elementScore(z.element, petElement);
  } else if (input.vibe) {
    // 생일이 없으면 성향으로 가볍게 보정
    score += (hashStr(`${seed}|vibe`) % 5) - 2;
  }

  score = Math.max(52, Math.min(98, score));
  return { score, ownerSign, ownerElement, petElement };
}

// ─── AI 프롬프트 ─────────────────────────────────────────
function buildPrompt(args: {
  ownerName: string;
  ownerSign: string | null;
  ownerElement: Element | null;
  vibe: Vibe | null;
  petName: string;
  speciesLabel: string;
  personality: Personality | null;
  score: number;
  tier: string;
}): string {
  const ownerBits = [args.ownerName];
  if (args.ownerSign && args.ownerElement) ownerBits.push(`${args.ownerSign} (${args.ownerElement})`);
  if (args.vibe) ownerBits.push(`vibe: ${VIBE_LABEL[args.vibe]}`);

  const petBits = [args.petName, `a ${args.speciesLabel}`];
  if (args.personality) petBits.push(`personality: ${args.personality}`);

  return `You are Paw Labo's pet-and-owner compatibility reader. You write warm, funny, specific readings that pet owners screenshot and share.

Owner: ${ownerBits.join(", ")}
Pet: ${petBits.join(", ")}
Compatibility score: ${args.score}% — "${args.tier}". This score is already decided. Explain it; never restate, round, or contradict the number, and never invent a different score.

Rules:
- Write in English, second person, present tense. Talk to the owner.
- Be specific and physical: napping spots, treats, doorways, 6 a.m., the couch, tiny rituals.
- Warm and playful. Never mean, never medical, behavioural, training, or health advice.
- No hashtags, no emojis, no quotation marks inside the strings.

Return JSON only:
{
  "chemistry": "2 short sentences, max 32 words, why this pair works (or why they clash amusingly)",
  "sweet_spots": ["3 items, each max 9 words, a concrete matching trait or shared habit"],
  "watch_out": "1 sentence, max 22 words, a small funny friction point",
  "share_line": "max 12 words, quotable, e.g. a verdict line about the pair"
}`;
}

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    chemistry: { type: Type.STRING },
    sweet_spots: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      minItems: 3,
      maxItems: 3,
    },
    watch_out: { type: Type.STRING },
    share_line: { type: Type.STRING },
  },
  required: ["chemistry", "sweet_spots", "watch_out", "share_line"],
};

// ─── 결정론적 폴백 (AI 실패 시에도 결과는 나온다) ─────────
const VIBE_ENERGY: Record<Vibe, string> = {
  cozy: "slow-Sunday energy",
  adventure: "go-anywhere energy",
  social: "meet-everyone energy",
  planner: "everything-in-its-place energy",
  dreamer: "head-in-the-clouds energy",
  busy: "always-running energy",
};

const PET_TRAIT: Record<Personality, string> = {
  energetic: "boundless zoomies",
  calm: "unbothered calm",
  timid: "shy little heart",
  bold: "no-fear boldness",
};

type FallbackCtx = {
  ownerName: string;
  petName: string;
  speciesLabel: string;
  energy: string;
  trait: string;
  score: number;
  tier: Tier;
  seed: number;
};

/** 찰떡 포인트 문장 풀 — 조합마다 다른 3개가 뽑히도록 해시로 섞는다 */
const SPOT_POOL: ((c: FallbackCtx) => string)[] = [
  (c) => `${c.petName} reads ${c.ownerName}'s mood before words happen.`,
  () => `Shared snack negotiations, always ending in a split.`,
  (c) => `${c.petName} claims the warmest spot on the couch — yours.`,
  () => `Weekend plans are made for two, never for one.`,
  (c) => `Phone photos: about 90% of them are ${c.petName}.`,
  (c) => `${c.ownerName} brings ${c.energy}; ${c.petName} brings ${c.trait}.`,
  () => `Both of you recharge in the same quiet corner.`,
  () => `Same greeting at the door, every single day.`,
  (c) => `${c.petName} rules the bed; ${c.ownerName} pretends not to notice.`,
  () => `One sunbeam, two nappers, a perfect afternoon.`,
  (c) => `The full ${c.speciesLabel} routine: stretch, stare, demand snack.`,
  (c) => `${c.ownerName} plans the walk; ${c.petName} decides the route.`,
  () => `Both of you are terrible at leaving the house on time.`,
  () => `A shared language of tiny sounds and long looks.`,
];

function pick<T>(pool: T[], seed: number, count: number): T[] {
  const out: T[] = [];
  let idx = seed % pool.length;
  let step = 1 + (seed % Math.max(1, pool.length - 1));
  while (out.length < count && out.length < pool.length) {
    if (!out.includes(pool[idx])) out.push(pool[idx]);
    idx = (idx + step) % pool.length;
    if (idx === seed % pool.length) step = 1;
  }
  return out;
}

function buildFallback(args: {
  ownerName: string;
  petName: string;
  speciesLabel: string;
  vibe: Vibe | null;
  personality: Personality | null;
  score: number;
  tier: Tier;
  seed: number;
}): { chemistry: string; sweet_spots: string[]; watch_out: string; share_line: string } {
  const { ownerName, petName, speciesLabel, vibe, personality, score, tier, seed } = args;
  const ctx: FallbackCtx = {
    ownerName,
    petName,
    speciesLabel,
    energy: vibe ? VIBE_ENERGY[vibe] : "steady everyday energy",
    trait: personality ? PET_TRAIT[personality] : "small daily rituals",
    score,
    tier,
    seed,
  };

  const chemistry: Record<Tier, string[]> = {
    soulmate: [
      `${ownerName} and ${petName} run on the same rhythm — one look across the room and the plan is settled.`,
      `Same wavelength, different species: ${petName} naps when ${ownerName} naps, and the whole house exhales.`,
    ],
    inseparable: [
      `${petName} follows ${ownerName} from room to room, and neither of you would call that a problem.`,
      `${ownerName} is ${petName}'s person, and ${petName} is the reason ${ownerName} never really sits alone.`,
    ],
    bestFriends: [
      `${ownerName}'s ${ctx.energy} gives ${petName} a daily adventure; ${petName} gives it back as pure loyalty.`,
      `Not the same animal, same idea: you two make an excellent team and a slightly chaotic pair of housemates.`,
    ],
    growing: [
      `You two speak slightly different languages — ${ownerName} plans, ${petName} improvises — and it mostly works.`,
      `Still translating each other: ${ownerName} reads the slow blinks, ${petName} tolerates the schedule.`,
    ],
    chaotic: [
      `Total opposites: ${ownerName} keeps the schedule, ${petName} keeps the chaos, and somehow the day still ends on the couch.`,
      `A partnership of friendly disagreement — nobody wins the argument, everybody gets a treat afterwards.`,
    ],
  };

  const watchOut: Record<Tier, string[]> = {
    soulmate: [
      `You spoil each other, so the 6 a.m. alarm is a suggestion ${petName} ignores.`,
      `Two soft hearts, one rule: nobody in this house ever says no to a snack.`,
    ],
    inseparable: [
      `${petName} will object loudly the first time ${ownerName} leaves for a weekend.`,
      `Separation is theoretical: ${petName} has already packed itself into ${ownerName}'s bag.`,
    ],
    bestFriends: [
      `Two adventurers, one budget — someone keeps buying unnecessary toys.`,
      `${ownerName} says "one more minute"; ${petName} has never accepted that number.`,
    ],
    growing: [
      `${ownerName} says "just once"; ${petName}, being a ${speciesLabel}, hears "every day, forever".`,
      `${petName} is not ignoring ${ownerName}; it is simply running a different operating system.`,
    ],
    chaotic: [
      `Mornings are a negotiation and ${petName} holds the better cards.`,
      `${petName} steals ${ownerName}'s spot the moment it is vacated — every time, without exception.`,
    ],
  };

  const shareLines: string[] = [
    `${ownerName} × ${petName}: ${score}% and happily stuck with each other.`,
    `${score}% compatible: ${petName} already knew.`,
    `${ownerName} + ${petName}: ${score}% of pure household chemistry.`,
  ];

  return {
    chemistry: chemistry[tier][seed % chemistry[tier].length],
    sweet_spots: pick(SPOT_POOL, seed, 3).map((f) => f(ctx)),
    watch_out: watchOut[tier][seed % watchOut[tier].length],
    share_line: shareLines[seed % shareLines.length],
  };
}

async function generate(ai: GoogleGenAI, model: string, prompt: string, budgetMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  try {
    return await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        temperature: 0.95,
        maxOutputTokens: 600,
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
        abortSignal: controller.signal,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

// ─── 핸들러 ─────────────────────────────────────────────
export async function POST(req: NextRequest) {
  let ownerName = "";
  let petName = "";

  try {
    const body = await req.json();

    ownerName = String(body.ownerName ?? "").trim().slice(0, 40);
    petName = String(body.petName ?? "").trim().slice(0, 40);
    const speciesKey = String(body.species ?? "");
    const vibeRaw = body.ownerVibe ? String(body.ownerVibe) : null;
    const personalityRaw = body.petPersonality ? String(body.petPersonality) : null;

    const month = body.ownerMonth ? Number(body.ownerMonth) : null;
    const day = body.ownerDay ? Number(body.ownerDay) : null;

    if (!ownerName || !petName) {
      return NextResponse.json({ error: "Both names are required." }, { status: 400 });
    }
    if (!SPECIES[speciesKey]) {
      return NextResponse.json({ error: "Unknown species." }, { status: 400 });
    }
    if (
      (month !== null && (month < 1 || month > 12)) ||
      (day !== null && (day < 1 || day > 31))
    ) {
      return NextResponse.json({ error: "Invalid birthday." }, { status: 400 });
    }

    const vibe = VIBES.includes(vibeRaw as Vibe) ? (vibeRaw as Vibe) : null;
    const personality = PERSONALITIES.includes(personalityRaw as Personality)
      ? (personalityRaw as Personality)
      : null;

    const speciesLabel = SPECIES[speciesKey].label;
    const { score, ownerSign, ownerElement, petElement } = computeScore({
      ownerName,
      petName,
      species: speciesKey,
      month,
      day,
      vibe,
      personality,
    });
    const tier = tierOf(score);

    const seed = hashStr(
      [
        ownerName.toLowerCase(),
        petName.toLowerCase(),
        speciesKey,
        month ?? 0,
        day ?? 0,
        vibe ?? "",
        personality ?? "",
      ].join("|"),
    );

    const fallback = buildFallback({
      ownerName,
      petName,
      speciesLabel,
      vibe,
      personality,
      score,
      tier,
      seed,
    });

    const payload = {
      score,
      tier,
      tierLabel: TIER_LABEL[tier],
      chemistry: fallback.chemistry,
      sweet_spots: fallback.sweet_spots,
      watch_out: fallback.watch_out,
      share_line: fallback.share_line,
      ownerSign,
      ownerElement,
      petElement,
      source: "fallback" as "fallback" | "ai",
    };

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error("[compatibility] GEMINI_API_KEY not set — returning deterministic result");
      return NextResponse.json({ result: payload });
    }

    const ai = new GoogleGenAI({ apiKey });
    const prompt = buildPrompt({
      ownerName,
      ownerSign,
      ownerElement,
      vibe,
      petName,
      speciesLabel,
      personality,
      score,
      tier: TIER_LABEL[tier],
    });

    try {
      const t1 = Date.now();
      let raw = "";
      let lastError = "";

      for (const model of MODELS) {
        const remaining = AI_DEADLINE_MS - (Date.now() - t1);
        if (remaining < 3000) break;
        try {
          const response = await generate(ai, model, prompt, Math.min(10000, remaining));
          raw = response.text ?? "";
          if (raw.trim()) {
            console.log(`[compatibility] AI ok ${Date.now() - t1}ms via ${model}`);
            break;
          }
          lastError = `${model}: empty response`;
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
          console.error(`[compatibility] ${model} failed: ${lastError.slice(0, 140)}`);
        }
      }

      if (!raw.trim()) throw new Error(lastError || "AI_DEADLINE");
      const data = JSON.parse(raw) as {
        chemistry?: string;
        sweet_spots?: unknown;
        watch_out?: string;
        share_line?: string;
      };

      const spots = Array.isArray(data.sweet_spots)
        ? data.sweet_spots.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        : [];

      if (typeof data.chemistry === "string" && data.chemistry.trim() && spots.length >= 2) {
        payload.chemistry = data.chemistry.trim().slice(0, 400);
        payload.sweet_spots = spots.slice(0, 3).map((s) => s.trim().slice(0, 120));
        if (typeof data.watch_out === "string" && data.watch_out.trim()) {
          payload.watch_out = data.watch_out.trim().slice(0, 300);
        }
        if (typeof data.share_line === "string" && data.share_line.trim()) {
          payload.share_line = data.share_line.trim().slice(0, 160);
        }
        payload.source = "ai";
      }
    } catch (err) {
      console.error("[compatibility] AI failed, using deterministic result:", err);
    }

    return NextResponse.json({ result: payload });
  } catch (err) {
    console.error("[compatibility] FAIL", err);
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: `Generation failed: ${msg}` }, { status: 500 });
  }
}
