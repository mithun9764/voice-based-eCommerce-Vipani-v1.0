/** Fuzzy matching of spoken product and shop names against the live catalogue. */
import type { Product, Vendor } from "../../types";

/** Words that never identify a product on their own. */
export const MATCH_STOPWORDS = new Set(
  ("a an the me my i to for of in on at near from with and or some any show find search look looking want need get give please " +
    "can could you is are what which where how much many there under below less than within upto up max maximum above over more " +
    "rupees rs inr price budget cheap cheapest best rated popular trending now today this that it week neighbours neighbors bought buy " +
    "order purchase add cart again repeat compare vs versus between video videos play experiences posts reviews review shop shops store " +
    "stores vendor vendors open who sector hsr layout locality local around here hey vipani like liked products product items item " +
    "stock update set change toggle turn auto ad ads on off for price prices pack packs unit units piece pieces se kam ke andar tak").split(" "),
);

const tokensOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);

export function rankProducts(text: string, products: Product[]): Array<{ p: Product; score: number }> {
  const tokens = new Set(text.split(" ").filter((w) => w.length > 2 && !MATCH_STOPWORDS.has(w)));
  if (!tokens.size) return [];
  return products
    .map((p) => {
      let score = 0;
      for (const w of tokensOf(p.name)) if (tokens.has(w) || tokens.has(w.replace(/s$/, "")) || tokens.has(`${w}s`)) score += 2;
      for (const tag of p.tags) if (tokens.has(tag)) score += 0.5;
      return { p, score };
    })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score);
}

/** Best unambiguous product match, or undefined when nothing (or several equally) match. */
export function bestProduct(text: string, products: Product[]): Product | undefined {
  const ranked = rankProducts(text, products);
  if (!ranked.length) return undefined;
  if (ranked.length > 1 && ranked[0].score === ranked[1].score && ranked[0].score < 4) return undefined;
  return ranked[0].p;
}

/** Match a shop by its distinctive name words ("urban brew" → Urban Brew Café). */
export function bestVendor(text: string, vendors: Vendor[]): Vendor | undefined {
  const tokens = new Set(text.split(" "));
  let best: { v: Vendor; score: number } | undefined;
  for (const v of vendors) {
    const words = tokensOf(v.name).filter((w) => !MATCH_STOPWORDS.has(w) && !["and", "the", "store", "mart"].includes(w));
    const score = words.filter((w) => tokens.has(w) || tokens.has(w.replace(/s$/, ""))).length;
    if (score > 0 && (!best || score > best.score)) best = { v, score };
  }
  return best?.v;
}
