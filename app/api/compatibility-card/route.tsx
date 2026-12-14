/**
 * POST /api/compatibility-card
 * ─────────────────────────────────────────────────────────
 * 1080×1080 공유 이미지 — 주인 × 반려동물 궁합 카드
 *
 * /api/og(전생 카드)와 같은 방식:
 *  · @vercel/og + Node.js 런타임 (Turbopack Edge 버그 회피)
 *  · 하단에 pawlabo.com 워터마크
 *  · 한글 이름이 들어오면 Noto Sans KR을 추가로 받아 폴백 처리
 */

import { ImageResponse } from "@vercel/og";
import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ───── 폰트 로더 ─────
//  Satori는 WOFF2 미지원 → 구식 Chrome 41 UA 로 요청해야 TTF/WOFF 받음
async function loadGoogleFont(family: string, ua?: string): Promise<ArrayBuffer> {
  const familyParam = family.replace(/ /g, "+");
  const url = `https://fonts.googleapis.com/css2?family=${familyParam}&display=swap`;
  const css = await fetch(url, {
    headers: {
      // UA를 지정하지 않는 값(curl)으로 요청해야 Google이 WOFF2가 아닌 TTF를 준다.
      // Satori는 WOFF2를 못 읽고, WOFF도 폴백으로 떨어지는 경우가 있어 TTF가 안전하다.
      "User-Agent": ua ?? "curl/8.0",
    },
  }).then((r) => r.text());

  const match = css.match(/url\((https?:\/\/[^)]+)\)\s*format\(['"]?truetype['"]?\)/)
    ?? css.match(/url\((https?:\/\/[^)]+)\)\s*format\(['"]?opentype['"]?\)/)
    ?? css.match(/url\((https?:\/\/[^)]+)\)/);
  if (!match) throw new Error(`Font URL not found for ${family}`);
  return fetch(match[1]).then((r) => r.arrayBuffer());
}

// 모듈 레벨 캐시 — 요청마다 폰트를 다시 받지 않는다
type FontSet = { italiana: ArrayBuffer; outfit: ArrayBuffer };
let latinFonts: Promise<FontSet> | null = null;

function getLatinFonts(): Promise<FontSet> {
  if (!latinFonts) {
    latinFonts = Promise.all([loadGoogleFont("Italiana"), loadGoogleFont("Outfit")]).then(
      ([italiana, outfit]) => ({ italiana, outfit }),
    );
    latinFonts.catch(() => {
      latinFonts = null;
    });
  }
  return latinFonts;
}

let koreanFont: Promise<ArrayBuffer> | null = null;

function getKoreanFont(): Promise<ArrayBuffer> {
  if (!koreanFont) {
    // 한글은 서브셋이 아니라 전체 TTF를 받아야 글자가 빠지지 않는다.
    // UA를 지정하지 않으면 Google Fonts가 WOFF2 대신 TTF를 준다 (Satori는 WOFF2 미지원).
    koreanFont = loadGoogleFont("Noto Sans KR");
    koreanFont.catch(() => {
      koreanFont = null;
    });
  }
  return koreanFont;
}

const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;

function clampWords(text: string, maxWords: number, maxChars: number): string {
  const words = (text ?? "").trim().split(/\s+/).filter(Boolean);
  let out = words.slice(0, maxWords).join(" ");
  if (out.length > maxChars) out = out.slice(0, maxChars - 1).trimEnd() + "…";
  else if (words.length > maxWords) out = out + "…";
  return out;
}

function PawMark({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <ellipse cx="5.2" cy="10.2" rx="2.2" ry="2.8" />
      <ellipse cx="10.1" cy="6.6" rx="2.2" ry="3" />
      <ellipse cx="15.6" cy="6.9" rx="2.2" ry="3" />
      <ellipse cx="20" cy="11" rx="2.2" ry="2.8" />
      <path d="M12.6 11.4c2.6 0 5.4 2.1 6.6 4.4 1.2 2.4-.3 5-3 5-1.5 0-2.6-.6-3.7-.6-1.1 0-2.2.6-3.7.6-2.7 0-4.2-2.6-3-5 1.2-2.3 4-4.4 6.8-4.4z" />
    </svg>
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      ownerName?: string;
      petName?: string;
      score?: number;
      tierLabel?: string;
      chemistry?: string;
      sweet_spots?: string[];
      share_line?: string;
      photoBase64?: string;
      photoMime?: string;
    };

    const ownerName = (body.ownerName ?? "").trim().slice(0, 40);
    const petName = (body.petName ?? "").trim().slice(0, 40);
    const score = Math.max(0, Math.min(100, Math.round(Number(body.score) || 0)));

    if (!ownerName || !petName || !score) {
      return new Response("Missing fields", { status: 400 });
    }

    const tierLabel = clampWords(body.tierLabel ?? "", 6, 48) || "Compatibility";
    const chemistry = clampWords(body.chemistry ?? "", 34, 210);
    const shareLine = clampWords(body.share_line ?? "", 14, 110);
    const spots = (Array.isArray(body.sweet_spots) ? body.sweet_spots : [])
      .filter((s) => typeof s === "string" && s.trim().length > 0)
      .slice(0, 2)
      .map((s) => clampWords(s, 11, 96));

    const photoSrc =
      body.photoBase64 && body.photoMime
        ? `data:${body.photoMime};base64,${body.photoBase64}`
        : null;

    const fonts = await getLatinFonts();
    const needsKorean = HANGUL.test([ownerName, petName, tierLabel, chemistry, shareLine, ...spots].join(" "));

    let korean: ArrayBuffer | null = null;
    if (needsKorean) {
      try {
        korean = await getKoreanFont();
      } catch (err) {
        console.error("[compat-card] Korean font unavailable:", err);
      }
    }

    const fontList = [
      { name: "Italiana", data: fonts.italiana, style: "normal" as const, weight: 400 as const },
      { name: "Outfit", data: fonts.outfit, style: "normal" as const, weight: 400 as const },
      ...(korean
        ? [{ name: "NotoKR", data: korean, style: "normal" as const, weight: 400 as const }]
        : []),
    ];
    const bodyFont = korean ? "Outfit, NotoKR" : "Outfit";
    const displayFont = korean ? "Italiana, NotoKR" : "Italiana";

    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            backgroundColor: "#1A2420",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "36px 44px 26px",
            fontFamily: bodyFont,
          }}
        >
          <div
            style={{
              width: "100%",
              flex: 1,
              backgroundColor: "#FAFAF8",
              borderRadius: 44,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              padding: "46px 60px 38px",
              boxShadow: "0 32px 64px rgba(0,0,0,0.28)",
            }}
          >
            {/* 초상 — 사진이 있으면 원형, 없으면 발도장 */}
            <div
              style={{
                width: 232,
                height: 232,
                borderRadius: 116,
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                backgroundColor: photoSrc ? "#FAFAF8" : "#EFF1EA",
                boxShadow:
                  "0 0 0 6px #FAFAF8, 0 0 0 10px #2E3D34, 0 12px 32px rgba(0,0,0,0.18)",
              }}
            >
              {photoSrc ? (
                <img
                  src={photoSrc}
                  alt=""
                  width={232}
                  height={232}
                  style={{ objectFit: "cover", width: 232, height: 232, borderRadius: 116 }}
                />
              ) : (
                <PawMark size={106} color="#6B1F2C" />
              )}
            </div>

            {/* eyebrow */}
            <div
              style={{
                marginTop: 30,
                fontSize: 17,
                letterSpacing: 5,
                color: "#6B7280",
                fontWeight: 700,
                display: "flex",
              }}
            >
              OWNER × PET COMPATIBILITY
            </div>

            {/* 이름 */}
            <div
              style={{
                marginTop: 10,
                fontFamily: displayFont,
                fontSize: 60,
                color: "#111827",
                textAlign: "center",
                lineHeight: 1.1,
                maxWidth: 860,
                display: "flex",
              }}
            >
              {ownerName} × {petName}
            </div>

            {/* 점수 */}
            <div
              style={{
                marginTop: 14,
                display: "flex",
                flexDirection: "row",
                alignItems: "flex-end",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  fontFamily: displayFont,
                  fontSize: 122,
                  lineHeight: 1,
                  color: "#6B1F2C",
                  display: "flex",
                }}
              >
                {score}
              </div>
              <div
                style={{
                  fontSize: 40,
                  lineHeight: 1,
                  color: "#6B1F2C",
                  marginBottom: 18,
                  marginLeft: 4,
                  display: "flex",
                }}
              >
                %
              </div>
            </div>

            <div
              style={{
                marginTop: 2,
                fontSize: 20,
                letterSpacing: 2.5,
                textTransform: "uppercase",
                color: "#9CA3AF",
                fontWeight: 700,
                display: "flex",
                textAlign: "center",
                maxWidth: 800,
              }}
            >
              {tierLabel}
            </div>

            {/* 게이지 */}
            <div
              style={{
                marginTop: 20,
                width: 440,
                height: 8,
                borderRadius: 4,
                backgroundColor: "#EDEBE4",
                display: "flex",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${score}%`,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: "#6B1F2C",
                  display: "flex",
                }}
              />
            </div>

            {/* 구분선 */}
            <div
              style={{
                width: 60,
                height: 2,
                backgroundColor: "#2E3D34",
                marginTop: 28,
                marginBottom: 22,
                display: "flex",
              }}
            />

            {/* 케미 */}
            <div
              style={{
                fontSize: 27,
                color: "#1F2937",
                textAlign: "center",
                lineHeight: 1.5,
                maxWidth: 790,
                display: "flex",
              }}
            >
              {chemistry}
            </div>

            {/* 찰떡 포인트 */}
            <div
              style={{
                marginTop: 22,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 9,
                maxWidth: 800,
              }}
            >
              {spots.map((spot, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "center",
                    fontSize: 21,
                    color: "#374151",
                    lineHeight: 1.35,
                  }}
                >
                  <svg width={13} height={13} viewBox="0 0 12 12" style={{ marginRight: 10, flexShrink: 0 }}>
                    <path d="M6 0L12 6L6 12L0 6Z" fill="#B08A3E" />
                  </svg>
                  <span style={{ display: "flex" }}>{spot}</span>
                </div>
              ))}
            </div>

            {/* 한 줄 평 */}
            {shareLine ? (
              <div
                style={{
                  marginTop: 24,
                  fontSize: 22,
                  fontStyle: "italic",
                  color: "#6B7280",
                  textAlign: "center",
                  maxWidth: 780,
                  display: "flex",
                }}
              >
                {`"${shareLine}"`}
              </div>
            ) : null}
          </div>

          {/* 워터마크 */}
          <div
            style={{
              height: 30,
              marginTop: 12,
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="#B7C6BA">
              <ellipse cx="5.2" cy="10.2" rx="2.2" ry="2.8" />
              <ellipse cx="10.1" cy="6.6" rx="2.2" ry="3" />
              <ellipse cx="15.6" cy="6.9" rx="2.2" ry="3" />
              <ellipse cx="20" cy="11" rx="2.2" ry="2.8" />
              <path d="M12.6 11.4c2.6 0 5.4 2.1 6.6 4.4 1.2 2.4-.3 5-3 5-1.5 0-2.6-.6-3.7-.6-1.1 0-2.2.6-3.7.6-2.7 0-4.2-2.6-3-5 1.2-2.3 4-4.4 6.8-4.4z" />
            </svg>
            <span
              style={{
                display: "flex",
                fontSize: 22,
                letterSpacing: 3.5,
                fontWeight: 600,
                color: "#B7C6BA",
              }}
            >
              pawlabo.com
            </span>
          </div>
        </div>
      ),
      { width: 1080, height: 1080, fonts: fontList },
    );
  } catch (err) {
    console.error("[compat-card] error:", err);
    const msg = err instanceof Error ? err.message : "Unknown";
    return new Response(`Image generation failed: ${msg}`, { status: 500 });
  }
}
