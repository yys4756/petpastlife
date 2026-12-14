import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { Lang } from "@/lib/translations";
import { CompatibilityPageClient } from "./CompatibilityPageClient";

const BASE = "https://pawlabo.com";

export const metadata: Metadata = {
  title: "Pet & Owner Compatibility Test | Paw Labo",
  description:
    "How compatible are you and your pet? Get a free AI compatibility score, your chemistry, and a shareable 1080×1080 card. Cats, dogs, rabbits and more.",
  keywords: [
    "pet and owner compatibility",
    "pet compatibility test",
    "dog owner compatibility",
    "cat owner compatibility",
    "pet matching quiz",
    "pawlabo",
  ],
  alternates: { canonical: `${BASE}/compatibility` },
  openGraph: {
    title: "Pet & Owner Compatibility — Paw Labo",
    description:
      "Find out how well you and your pet really match. A playful AI compatibility reading with a shareable score card.",
    url: `${BASE}/compatibility`,
    type: "website",
    siteName: "Paw Labo",
  },
  twitter: {
    card: "summary_large_image",
    title: "Pet & Owner Compatibility — Paw Labo",
    description:
      "Find out how well you and your pet really match. A playful AI compatibility reading with a shareable score card.",
  },
};

export default async function CompatibilityPage() {
  const cookieStore = await cookies();
  const lang: Lang = (cookieStore.get("NEXT_LOCALE")?.value as Lang) ?? "en";
  return <CompatibilityPageClient lang={lang} />;
}
