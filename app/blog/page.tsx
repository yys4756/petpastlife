import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { cookies } from "next/headers";
import { posts } from "./_posts";
import { translations, type Lang } from "@/lib/translations";

const BASE = "https://pawlabo.com";

export const metadata: Metadata = {
  title: "Paw Labo Blog — Pet Past Lives, Behavior & Horoscopes",
  description: "Stories, science, and history about pets, past lives, and the ancient bond between animals and humans. Paw Labo.",
  alternates: { canonical: `${BASE}/blog` },
  openGraph: {
    title: "Paw Labo Blog — Pet Past Lives, Behavior & Horoscopes",
    description: "Stories, science, and history about pets, past lives, and the ancient bond between animals and humans.",
    url: `${BASE}/blog`,
    type: "website",
    siteName: "Paw Labo",
  },
  twitter: {
    card: "summary_large_image",
    title: "Paw Labo Blog — Pet Past Lives, Behavior & Horoscopes",
    description: "Stories, science, and history about pets, past lives, and the ancient bond between animals and humans.",
  },
};

export default async function BlogPage() {
  const cookieStore = await cookies();
  const lang: Lang = (cookieStore.get("NEXT_LOCALE")?.value as Lang) ?? "en";
  const t = translations.blog;

  const sorted = [...posts].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );

  const locale = lang === "ko" ? "ko-KR" : "en-US";

  return (
    <main className="page-wrap" style={{ alignItems: "flex-start", paddingTop: "4rem" }}>
      <div style={{ width: "100%", maxWidth: "42rem", margin: "0 auto" }}>
        <div className="card">
          <div className="card-header">
            <h1 className="title" style={{ fontSize: "2.5rem" }}>{t.title[lang]}</h1>
            <p className="subtitle">{t.subtitle[lang]}</p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
            {sorted.map((post) => (
              <article key={post.slug}>
                <div style={{ display: "flex", gap: "1rem", alignItems: "flex-start" }}>
                  {post.image && (
                    <Link href={`/blog/${post.slug}`} style={{ flexShrink: 0 }}>
                      <Image
                        src={post.image}
                        alt={lang === "ko" ? post.titleKo : post.title}
                        width={90}
                        height={68}
                        style={{
                          objectFit: "cover",
                          borderRadius: "0.375rem",
                          display: "block",
                        }}
                      />
                    </Link>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "0.7rem",
                        letterSpacing: "0.15em",
                        textTransform: "uppercase",
                        color: "#9CA3AF",
                        marginBottom: "0.35rem",
                      }}
                    >
                      {new Date(post.date).toLocaleDateString(locale, {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })}
                    </div>
                    <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.15rem", lineHeight: 1.3 }}>
                      <Link
                        href={`/blog/${post.slug}`}
                        style={{ color: "#1F2937", textDecoration: "none" }}
                      >
                        {lang === "ko" ? post.titleKo : post.title}
                      </Link>
                    </h2>
                    <p style={{ margin: 0, fontSize: "0.9rem", color: "#6B7280", lineHeight: 1.6 }}>
                      {lang === "ko" ? post.excerptKo : post.excerpt}
                    </p>
                    <Link
                      href={`/blog/${post.slug}`}
                      style={{
                        display: "inline-block",
                        marginTop: "0.6rem",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                        color: "#6B1F2C",
                        textDecoration: "none",
                      }}
                    >
                      {t.readMore[lang]}
                    </Link>
                  </div>
                </div>

                <div
                  style={{
                    height: "1px",
                    background: "#E5E7EB",
                    marginTop: "1.5rem",
                  }}
                />
              </article>
            ))}
          </div>
        </div>

        <p className="footer-note" style={{ marginTop: "1.5rem" }}>
          <a href="/" style={{ color: "rgba(255,255,255,0.6)" }}>
            {t.tryPastLife[lang]}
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
