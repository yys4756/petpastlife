"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { translations } from "@/lib/translations";
import type { Lang } from "@/lib/translations";

export function NavBar({ lang }: { lang: Lang }) {
  const pathname = usePathname();

  const NAV_ITEMS = [
    { label: translations.nav.pastLife[lang], href: "/" },
    { label: translations.nav.horoscope[lang], href: "/horoscope" },
    { label: translations.nav.compatibility[lang], href: "/compatibility" },
    { label: translations.nav.blog[lang], href: "/blog" },
  ];

  return (
    <nav className="site-nav">
      <Link href="/" className="site-nav-brand">
        <span style={{ fontSize: "1.25rem" }}>🐾</span>
        <span className="site-nav-brand-text">Paw Labo</span>
      </Link>

      <div className="site-nav-links">
        {NAV_ITEMS.map(({ label, href }) => {
          const isActive = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`site-nav-link${isActive ? " is-active" : ""}`}
            >
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
