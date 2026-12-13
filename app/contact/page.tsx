import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { translations, type Lang } from "@/lib/translations";

const BASE = "https://pawlabo.com";

export const metadata: Metadata = {
  title: "Contact Paw Labo — Feedback, Privacy Questions & Partnerships",
  description:
    "Email Paw Labo about feedback, privacy and data questions, bugs, or partnerships. Every message reaches a person, and we usually reply within two business days.",
  alternates: { canonical: `${BASE}/contact` },
  openGraph: {
    title: "Contact Paw Labo — Feedback, Privacy Questions & Partnerships",
    description:
      "Email Paw Labo about feedback, privacy and data questions, bugs, or partnerships. We usually reply within two business days.",
    url: `${BASE}/contact`,
    type: "website",
    siteName: "Paw Labo",
  },
  twitter: {
    card: "summary_large_image",
    title: "Contact Paw Labo — Feedback, Privacy Questions & Partnerships",
    description:
      "Email Paw Labo about feedback, privacy and data questions, bugs, or partnerships.",
  },
};

export default async function ContactPage() {
  const cookieStore = await cookies();
  const lang: Lang = (cookieStore.get("NEXT_LOCALE")?.value as Lang) ?? "en";
  const t = translations.contact;

  return (
    <main className="page-wrap" style={{ alignItems: "flex-start", paddingTop: "4rem" }}>
      <div style={{ width: "100%", maxWidth: "42rem", margin: "0 auto" }}>
        <div className="card">
          <div className="card-header">
            <h1 className="title">{t.title[lang]}</h1>
            <p className="subtitle">{t.subtitle[lang]}</p>
          </div>

          <Section title={t.s1Title[lang]}>
            {t.s1Prefix[lang]}{" "}
            <a href="mailto:rs21140@hanyang.ac.kr" style={{ color: "#6B1F2C", fontWeight: 600 }}>
              rs21140@hanyang.ac.kr
            </a>
            <br />
            {t.s1After[lang]}
          </Section>

          <Section title={t.s2Title[lang]}>{t.s2Body[lang]}</Section>

          <Section title={t.s3Title[lang]}>
            {t.s3Body[lang]}{" "}
            <Link href="/privacy" style={{ color: "#6B1F2C", fontWeight: 600 }}>
              {t.s3Link[lang]}
            </Link>{" "}
            {t.s3Middle[lang]}
          </Section>

          <Section title={t.s4Title[lang]}>{t.s4Body[lang]}</Section>

          <Section title={t.s5Title[lang]}>
            {t.s5Body[lang]}{" "}
            <Link href="/about" style={{ color: "#6B1F2C" }}>
              {t.s5About[lang]}
            </Link>
            {" "}
            {t.s5Middle1[lang]}
            <Link href="/terms" style={{ color: "#6B1F2C" }}>
              {t.s5Terms[lang]}
            </Link>
            {t.s5Middle2[lang]}
          </Section>
        </div>

        <p className="footer-note" style={{ marginTop: "1.5rem" }}>
          <Link href="/" style={{ color: "rgba(255,255,255,0.6)" }}>
            {t.tryItNow[lang]}
          </Link>
          {" · "}
          <Link href="/about" style={{ color: "rgba(255,255,255,0.6)" }}>
            {translations.home.about[lang]}
          </Link>
          {" · "}
          <Link href="/terms" style={{ color: "rgba(255,255,255,0.6)" }}>
            {translations.home.terms[lang]}
          </Link>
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
