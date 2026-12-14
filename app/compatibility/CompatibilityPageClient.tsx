"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PersonalitySelect, type Personality } from "@/components/PersonalitySelect";
import { translations, type Lang } from "@/lib/translations";

const t = translations.compatibility;

type SpeciesKey = "cat" | "dog" | "rabbit" | "bird" | "hamster" | "guinea_pig" | "other";
type VibeKey = "cozy" | "adventure" | "social" | "planner" | "dreamer" | "busy";
type Tier = "soulmate" | "inseparable" | "bestFriends" | "growing" | "chaotic";

const SPECIES: SpeciesKey[] = ["cat", "dog", "rabbit", "bird", "hamster", "guinea_pig", "other"];

const ELEMENT_KO: Record<string, string> = { Fire: "불", Earth: "흙", Air: "공기", Water: "물" };

const SIGN_KO: Record<string, string> = {
  Aries: "양자리", Taurus: "황소자리", Gemini: "쌍둥이자리", Cancer: "게자리",
  Leo: "사자자리", Virgo: "처녀자리", Libra: "천칭자리", Scorpio: "전갈자리",
  Sagittarius: "사수자리", Capricorn: "염소자리", Aquarius: "물병자리", Pisces: "물고기자리",
};
const VIBES: VibeKey[] = ["cozy", "adventure", "social", "planner", "dreamer", "busy"];

type CompatibilityData = {
  score: number;
  tier: Tier;
  tierLabel: string;
  chemistry: string;
  sweet_spots: string[];
  watch_out: string;
  share_line: string;
  ownerSign?: string | null;
  ownerElement?: string | null;
  petElement?: string | null;
};

// 사진 → 700px JPEG base64 (OG 카드 요청 본문을 가볍게)
async function resizeAndEncode(file: File, maxDim: number): Promise<{ base64: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const ratio = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight, 1);
        canvas.width = Math.round(img.naturalWidth * ratio);
        canvas.height = Math.round(img.naturalHeight * ratio);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas context unavailable");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        resolve({ base64: dataUrl.split(",")[1], mime: "image/jpeg" });
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Photo could not be loaded"));
    };
    img.src = url;
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CompatibilityPageClient({ lang }: { lang: Lang }) {
  const [ownerName, setOwnerName] = useState("");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [vibe, setVibe] = useState<VibeKey | "">("");
  const [petName, setPetName] = useState("");
  const [species, setSpecies] = useState<SpeciesKey>("dog");
  const [personality, setPersonality] = useState<Personality | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CompatibilityData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"idle" | "share" | "download">("idle");
  const blobRef = useRef<Blob | null>(null);

  const canSubmit = Boolean(ownerName.trim() && petName.trim() && !loading);
  const monthLabels = lang === "ko"
    ? ["1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"]
    : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const handlePhoto = (file: File | null | undefined) => {
    if (!file) {
      setPhotoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPhoto(null);
      blobRef.current = null;
      return;
    }
    if (!file.type.startsWith("image/")) return;
    setPhoto(file);
    setPhotoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    blobRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    setResult(null);
    blobRef.current = null;
    try {
      const res = await fetch("/api/compatibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerName: ownerName.trim(),
          ownerMonth: month || undefined,
          ownerDay: day || undefined,
          ownerVibe: vibe || undefined,
          petName: petName.trim(),
          species,
          petPersonality: personality || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Something went wrong");
      setResult(json.result as CompatibilityData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setResult(null);
    setError(null);
    setOwnerName("");
    setMonth("");
    setDay("");
    setVibe("");
    setPetName("");
    setPersonality(null);
    handlePhoto(null);
  };

  async function cardBlob(): Promise<Blob> {
    if (blobRef.current) return blobRef.current;
    if (!result) throw new Error("No result");

    let photoBase64: string | undefined;
    let photoMime: string | undefined;
    if (photo) {
      const encoded = await resizeAndEncode(photo, 700);
      photoBase64 = encoded.base64;
      photoMime = encoded.mime;
    }

    const res = await fetch("/api/compatibility-card", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ownerName: ownerName.trim(),
        petName: petName.trim(),
        score: result.score,
        tierLabel: result.tierLabel,
        chemistry: result.chemistry,
        sweet_spots: result.sweet_spots,
        share_line: result.share_line,
        photoBase64,
        photoMime,
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(txt || `Image generation failed (${res.status})`);
    }
    const blob = await res.blob();
    blobRef.current = blob;
    return blob;
  }

  const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "pet";
  const filename = `${slug(ownerName)}-x-${slug(petName)}-compatibility.png`;

  async function handleShare() {
    if (busy !== "idle") return;
    setBusy("share");
    try {
      const blob = await cardBlob();
      const file = new File([blob], filename, { type: "image/png" });
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const shareData = {
        title: `${ownerName} × ${petName} — ${result?.score}% compatible`,
        text: `${result?.share_line} Find out yours → ${origin}/compatibility`,
        files: [file],
      };

      if (typeof navigator !== "undefined" && "canShare" in navigator && navigator.canShare(shareData)) {
        await navigator.share(shareData);
      } else if (typeof navigator !== "undefined" && "share" in navigator) {
        await navigator.share({ title: shareData.title, text: shareData.text, url: `${origin}/compatibility` });
      } else {
        downloadBlob(blob, filename);
      }
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") {
        console.error("[compat share] failed:", err);
        alert(t.shareFailed[lang]);
      }
    } finally {
      setBusy("idle");
    }
  }

  async function handleDownload() {
    if (busy !== "idle") return;
    setBusy("download");
    try {
      const blob = await cardBlob();
      downloadBlob(blob, filename);
    } catch (err) {
      console.error("[compat download] failed:", err);
      alert(t.downloadFailed[lang]);
    } finally {
      setBusy("idle");
    }
  }

  const speciesLabel = translations.compatibility.speciesNames[species][lang];
  const tierLabel = result ? t.tiers[result.tier][lang] : "";

  // ───────── 결과 화면 ─────────
  if (result) {
    return (
      <main className="page-wrap" style={{ alignItems: "flex-start", paddingTop: "2.5rem" }}>
        <div style={{ width: "100%", maxWidth: "30rem", margin: "0 auto" }}>
          <div className="card fade-in">
            <header className="result-header">
              {photoUrl && (
                <div className="pet-portrait">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photoUrl} alt={petName} />
                </div>
              )}
              <div className="result-eyebrow">PAWLABO · COMPATIBILITY</div>
              <h1 className="result-name">
                {ownerName} × {petName}
              </h1>
              <div className="result-title-line">{speciesLabel}</div>
            </header>

            <div style={{ textAlign: "center", marginTop: "1.25rem" }}>
              <div
                style={{
                  fontSize: "0.65rem",
                  letterSpacing: "0.2em",
                  fontWeight: 600,
                  textTransform: "uppercase",
                  color: "#6B7280",
                }}
              >
                {t.scoreLabel[lang]}
              </div>
              <div
                style={{
                  fontFamily: "var(--font-italiana), Georgia, serif",
                  fontSize: "4.25rem",
                  lineHeight: 1,
                  color: "#6B1F2C",
                  marginTop: "0.25rem",
                }}
              >
                {result.score}
                <span style={{ fontSize: "1.5rem", marginLeft: "0.15rem" }}>%</span>
              </div>
              <div
                style={{
                  fontSize: "0.8rem",
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  fontWeight: 600,
                  color: "#9CA3AF",
                  marginTop: "0.35rem",
                }}
              >
                {tierLabel}
              </div>
              <div className="compat-meter">
                <div className="compat-meter-fill" style={{ width: `${result.score}%` }} />
              </div>
              {result.ownerSign && (
                <div style={{ fontSize: "0.7rem", color: "#9CA3AF", marginTop: "0.6rem" }}>
                  {lang === "ko" ? SIGN_KO[result.ownerSign] ?? result.ownerSign : result.ownerSign} ·{" "}
                  {lang === "ko"
                    ? `${ELEMENT_KO[result.ownerElement ?? ""] ?? ""} 기운 × ${ELEMENT_KO[result.petElement ?? ""] ?? ""} ${speciesLabel}`
                    : `${result.ownerElement ?? ""} owner × ${result.petElement ?? ""} ${speciesLabel}`}
                </div>
              )}
            </div>

            <div className="result-divider" />

            <section className="result-section">
              <div className="result-section-label">{t.chemistry[lang]}</div>
              <p className="result-section-body">{result.chemistry}</p>
            </section>

            <section className="result-section">
              <div className="result-section-label">{t.sweetSpots[lang]}</div>
              <ul className="result-echoes">
                {result.sweet_spots.map((spot, i) => (
                  <li key={i} className="result-echo">
                    <div className="result-echo-parallel">
                      <span className="result-echo-arrow">✦</span>
                      {spot}
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className="result-section">
              <div className="result-section-label">{t.watchOut[lang]}</div>
              <p className="result-section-body" style={{ fontStyle: "italic" }}>
                {result.watch_out}
              </p>
            </section>

            <div className="result-divider" />

            <div className="result-share">&ldquo;{result.share_line}&rdquo;</div>

            <div className="share-actions">
              <button
                type="button"
                onClick={handleShare}
                disabled={busy !== "idle"}
                className="share-btn share-btn-primary"
              >
                {busy === "share" ? t.preparing[lang] : t.share[lang]}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={busy !== "idle"}
                className="share-btn share-btn-secondary"
              >
                {busy === "download" ? t.preparing[lang] : t.download[lang]}
              </button>
            </div>

            <button type="button" onClick={handleReset} className="try-again-button">
              {t.tryAnother[lang]}
            </button>

            <p style={{ fontSize: "0.7rem", color: "#9CA3AF", textAlign: "center", marginTop: "0.75rem", marginBottom: 0 }}>
              {t.disclaimer[lang]}
            </p>
          </div>

          {/* Funnel */}
          <div className="card" style={{ marginTop: "1rem" }}>
            <p style={{ fontSize: "0.7rem", letterSpacing: "0.15em", textTransform: "uppercase", color: "#9CA3AF", margin: "0 0 0.75rem" }}>
              {t.funnelLabel[lang]}
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <Link href="/" style={{ textDecoration: "none" }}>
                <div style={{ border: "1px solid #E5E7EB", borderRadius: "0.5rem", padding: "0.875rem", display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.875rem", color: "#374151" }}>
                  🐾 {lang === "ko" ? `${petName}의 전생 보기` : `${petName}'s past life`}
                </div>
              </Link>
              <Link href="/horoscope" style={{ textDecoration: "none" }}>
                <div style={{ border: "1px solid #E5E7EB", borderRadius: "0.5rem", padding: "0.875rem", display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.875rem", color: "#374151" }}>
                  ⭐ {lang === "ko" ? `${petName}의 오늘 운세` : `${petName}'s daily horoscope`}
                </div>
              </Link>
              <Link href="/blog" style={{ textDecoration: "none" }}>
                <div style={{ border: "1px solid #E5E7EB", borderRadius: "0.5rem", padding: "0.875rem", display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.875rem", color: "#374151" }}>
                  📖 {translations.nav.blog[lang]}
                </div>
              </Link>
            </div>
          </div>

          <p className="footer-note" style={{ marginTop: "1.5rem" }}>
            <Link href="/" style={{ color: "rgba(255,255,255,0.6)" }}>{t.backPastLife[lang]}</Link>
            {" · "}
            <Link href="/privacy" style={{ color: "rgba(255,255,255,0.6)" }}>{translations.home.privacy[lang]}</Link>
            {" · "}
            <Link href="/contact" style={{ color: "rgba(255,255,255,0.6)" }}>{translations.home.contact[lang]}</Link>
          </p>
        </div>
      </main>
    );
  }

  // ───────── 입력 화면 ─────────
  const FAQ = [
    { q: t.faq1Q[lang], a: t.faq1A[lang] },
    { q: t.faq2Q[lang], a: t.faq2A[lang] },
    { q: t.faq3Q[lang], a: t.faq3A[lang] },
  ];

  return (
    <main className="page-wrap" style={{ alignItems: "flex-start" }}>
      <div className="page-inner fade-in" style={{ maxWidth: "34rem", margin: "0 auto", paddingBottom: "2rem" }}>
        <div className="card" style={{ marginBottom: "1rem" }}>
          <header className="card-header">
            <div style={{ fontSize: "2.5rem", lineHeight: 1, marginBottom: "1rem" }}>💞</div>
            <h1 className="title" style={{ fontSize: "1.9rem" }}>{t.title[lang]}</h1>
            <p className="subtitle">{t.subtitle[lang]}</p>
          </header>

          <form className="form" onSubmit={handleSubmit}>
            <div className="form-section-label">{t.youSection[lang]}</div>

            <div className="field">
              <label htmlFor="ownerName" className="field-label">{t.ownerName[lang]}</label>
              <input
                id="ownerName"
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder={t.ownerNamePlaceholder[lang]}
                maxLength={40}
                disabled={loading}
                className="text-input"
              />
            </div>

            <div className="field">
              <label className="field-label">
                {t.ownerBirthday[lang]}
                <span style={{ marginLeft: "0.4rem", fontSize: "0.7rem", color: "#9CA3AF", fontWeight: 400 }}>
                  {t.ownerBirthdayOptional[lang]}
                </span>
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <select
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  disabled={loading}
                  className="text-input"
                  style={{ cursor: "pointer" }}
                  aria-label={t.monthPlaceholder[lang]}
                >
                  <option value="">{t.monthPlaceholder[lang]}</option>
                  {monthLabels.map((m, i) => (
                    <option key={m} value={i + 1}>{m}</option>
                  ))}
                </select>
                <select
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                  disabled={loading}
                  className="text-input"
                  style={{ cursor: "pointer" }}
                  aria-label={t.dayPlaceholder[lang]}
                >
                  <option value="">{t.dayPlaceholder[lang]}</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="vibe" className="field-label">{t.ownerVibe[lang]}</label>
              <select
                id="vibe"
                value={vibe}
                onChange={(e) => setVibe(e.target.value as VibeKey | "")}
                disabled={loading}
                className="text-input"
                style={{ cursor: "pointer" }}
              >
                <option value="">{t.ownerVibePlaceholder[lang]}</option>
                {VIBES.map((v) => (
                  <option key={v} value={v}>{t.vibes[v][lang]}</option>
                ))}
              </select>
            </div>

            <div className="form-section-label">{t.petSection[lang]}</div>

            <div className="field">
              <label htmlFor="petName" className="field-label">{t.petName[lang]}</label>
              <input
                id="petName"
                type="text"
                value={petName}
                onChange={(e) => setPetName(e.target.value)}
                placeholder={t.petNamePlaceholder[lang]}
                maxLength={40}
                disabled={loading}
                className="text-input"
              />
            </div>

            <div className="field">
              <label htmlFor="species" className="field-label">{t.species[lang]}</label>
              <select
                id="species"
                value={species}
                onChange={(e) => setSpecies(e.target.value as SpeciesKey)}
                disabled={loading}
                className="text-input"
                style={{ cursor: "pointer" }}
              >
                {SPECIES.map((s) => (
                  <option key={s} value={s}>{t.speciesNames[s][lang]}</option>
                ))}
              </select>
            </div>

            <PersonalitySelect value={personality} onChange={setPersonality} lang={lang} />

            <div className="field">
              <label className="field-label">
                {t.photo[lang]}
                <span style={{ marginLeft: "0.4rem", fontSize: "0.7rem", color: "#9CA3AF", fontWeight: 400 }}>
                  {t.photoOptional[lang]}
                </span>
              </label>
              <div className="photo-wrap">
                <div
                  className={`photo-box ${dragging ? "dragging" : ""}`}
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    handlePhoto(e.dataTransfer.files[0]);
                  }}
                >
                  {photoUrl ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photoUrl} alt={petName || "Pet"} />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePhoto(null);
                        }}
                        className="photo-remove"
                        aria-label="Remove photo"
                      >
                        ✕
                      </button>
                    </>
                  ) : (
                    <div className="photo-placeholder">
                      <div className="photo-plus">+</div>
                      <p className="photo-hint">{t.photoAdd[lang]}</p>
                    </div>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => handlePhoto(e.target.files?.[0])}
                  />
                </div>
              </div>
              <p style={{ fontSize: "0.7rem", color: "#9CA3AF", margin: 0, textAlign: "center" }}>
                {t.photoNote[lang]}
              </p>
            </div>

            {error && <div className="error-banner">{error}</div>}

            <button
              type="submit"
              disabled={!canSubmit}
              className={`cta-button${loading ? " is-loading" : ""}`}
            >
              {loading ? (
                <span className="loading-text">
                  <span className="loading-dot" />
                  {t.loading[lang]}
                </span>
              ) : (
                t.cta[lang]
              )}
            </button>
            <p style={{ fontSize: "0.7rem", color: "#9CA3AF", textAlign: "center", margin: 0 }}>
              {t.freeNote[lang]}
            </p>
          </form>
        </div>

        {/* How it works */}
        <div className="card" style={{ marginBottom: "1rem" }}>
          <p style={{ fontSize: "0.7rem", letterSpacing: "0.15em", textTransform: "uppercase", color: "#9CA3AF", margin: "0 0 0.5rem" }}>
            {t.howTitle[lang]}
          </p>
          <p style={{ fontSize: "0.875rem", color: "#4B5563", lineHeight: 1.65, margin: 0 }}>
            {t.howBody[lang]}
          </p>
        </div>

        {/* FAQ */}
        <div className="card" style={{ marginBottom: "1.5rem" }}>
          <p style={{ fontSize: "0.7rem", letterSpacing: "0.15em", textTransform: "uppercase", color: "#9CA3AF", margin: "0 0 0.75rem" }}>
            {t.faqTitle[lang]}
          </p>
          {FAQ.map((item, i) => (
            <details key={i} style={{ borderTop: i > 0 ? "1px solid #F3F4F6" : undefined, padding: "0.75rem 0" }}>
              <summary style={{ fontSize: "0.9rem", fontWeight: 600, color: "#374151", cursor: "pointer", listStyle: "none" }}>
                {item.q}
              </summary>
              <p style={{ fontSize: "0.85rem", color: "#6B7280", lineHeight: 1.6, margin: "0.6rem 0 0" }}>
                {item.a}
              </p>
            </details>
          ))}
        </div>

        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: FAQ.map((item) => ({
                "@type": "Question",
                name: item.q,
                acceptedAnswer: { "@type": "Answer", text: item.a },
              })),
            }),
          }}
        />

        <p className="footer-note">
          <Link href="/" style={{ color: "rgba(255,255,255,0.75)" }}>{t.backPastLife[lang]}</Link>
          {" · "}
          <Link href="/horoscope" style={{ color: "rgba(255,255,255,0.75)" }}>{translations.nav.horoscope[lang]}</Link>
          {" · "}
          <Link href="/blog" style={{ color: "rgba(255,255,255,0.75)" }}>{translations.nav.blog[lang]}</Link>
          {" · "}
          <Link href="/privacy" style={{ color: "rgba(255,255,255,0.75)" }}>{translations.home.privacy[lang]}</Link>
          {" · "}
          <Link href="/contact" style={{ color: "rgba(255,255,255,0.75)" }}>{translations.home.contact[lang]}</Link>
        </p>
      </div>
    </main>
  );
}
