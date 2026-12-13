import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { translations, type Lang } from "@/lib/translations";

const BASE = "https://pawlabo.com";

export const metadata: Metadata = {
  title: "Terms of Service — Paw Labo",
  description:
    "Paw Labo terms of service. Free entertainment tool — all stories are fictional AI-generated content.",
  alternates: { canonical: `${BASE}/terms` },
  openGraph: {
    title: "Terms of Service — Paw Labo",
    description: "All stories are fictional AI-generated content for entertainment only.",
    url: `${BASE}/terms`,
    type: "website",
  },
  robots: { index: true, follow: true },
};

export default async function TermsPage() {
  const cookieStore = await cookies();
  const lang: Lang = (cookieStore.get("NEXT_LOCALE")?.value as Lang) ?? "en";
  const t = translations.terms;

  return (
    <main className="page-wrap" style={{ alignItems: "flex-start", paddingTop: "4rem" }}>
      <div style={{ width: "100%", maxWidth: "42rem", margin: "0 auto" }}>
        <div className="card">
          <h1 className="title" style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>
            {t.title[lang]}
          </h1>
          <p style={{ fontSize: "0.8rem", color: "#9CA3AF", marginTop: 0, marginBottom: "2rem" }}>
            {t.lastUpdated[lang]}
          </p>

          <Section title={t.s1Title[lang]}>
            {t.s1Body[lang]}
          </Section>

          <Section title={t.s2Title[lang]}>
            {t.s2Body[lang]}
          </Section>

          <Section title={t.s3Title[lang]}>
            {t.s3Body[lang]}
          </Section>

          <Section title={t.s4Title[lang]}>
            {t.s4Intro[lang]}
            <ul>
              <li>{t.s4Item1[lang]}</li>
              <li>{t.s4Item2[lang]}</li>
              <li>{t.s4Item3[lang]}</li>
              <li>{t.s4Item4[lang]}</li>
            </ul>
          </Section>

          <Section title={t.s5Title[lang]}>
            {t.s5Body[lang]}
          </Section>

          <Section title={t.s6Title[lang]}>
            {t.s6Body[lang]}
          </Section>

          <Section title={t.s7Title[lang]}>
            {t.s7Body[lang]}
          </Section>

          <Section title={t.s8Title[lang]}>
            {t.s8Body[lang]}{" "}
            <Link href="/contact" style={{ color: "#6B1F2C", fontWeight: 600 }}>
              {t.s8Link[lang]}
            </Link>
            {t.s8After[lang]}
          </Section>
        </div>

        <p className="footer-note" style={{ marginTop: "1.5rem" }}>
          <a href="/" style={{ color: "rgba(255,255,255,0.6)" }}>
            {t.back[lang]}
          </a>
          {" · "}
          <a href="/privacy" style={{ color: "rgba(255,255,255,0.6)" }}>
            {translations.privacy.title[lang]}
          </a>
          {" · "}
          <a href="/contact" style={{ color: "rgba(255,255,255,0.6)" }}>
            {translations.home.contact[lang]}
          </a>
        </p>
      </div>
    </main>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: "1.75rem" }}>
      <h2
        style={{
          fontSize: "0.65rem",
          letterSpacing: "0.2em",
          fontWeight: 600,
          textTransform: "uppercase",
          color: "#6B1F2C",
          marginBottom: "0.5rem",
          marginTop: 0,
        }}
      >
        {title}
      </h2>
      <div style={{ fontSize: "0.95rem", lineHeight: 1.7, color: "#374151" }}>
        {children}
      </div>
    </div>
  );
}
