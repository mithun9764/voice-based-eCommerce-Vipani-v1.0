/**
 * "Try saying…" hints, shared by the voice dock, the page hint chips and the
 * spoken "help" command. Keyed by role and route so each screen suggests what
 * actually works there.
 */
export type HintRole = "guest" | "customer" | "vendor" | "admin";

interface HintRule { match: RegExp; hints: string[] }

const RULES: Record<HintRole, HintRule[]> = {
  guest: [
    { match: /^\/login/, hints: ["Sign in as the demo customer", "Sign in as the demo vendor", "My email is ananya at vipani dot demo"] },
    { match: /^\/onboarding/, hints: ["I'm a customer", "I'm a shop owner"] },
    { match: /^\/product\//, hints: ["Who bought or liked this?", "Is this available right now?", "Play the top video review"] },
    { match: /^\/(shop|vendors)/, hints: ["Cold brew under 500", "Open bakeries", "What's trending?"] },
    { match: /.*/, hints: ["Sign in as the demo customer", "What's trending in Sector 2?", "Cold brew under 500"] },
  ],
  customer: [
    { match: /^\/product\//, hints: ["Who bought or liked this?", "Buy this hands-free", "Add 2 packs to cart", "Play the top video review", "Is this available right now?", "How much ad spend has this vendor saved?"] },
    { match: /^\/review\//, hints: ["5 stars saying the packaging was great", "4 stars saying fresh and on time"] },
    { match: /^\/cart/, hints: ["Checkout my cart", "Add one more cold brew"] },
    { match: /^\/orders/, hints: ["Reorder my last purchase", "Share feedback on my last order", "Post this purchase to the locality feed"] },
    { match: /^\/community/, hints: ["Who bought this?", "Show trending buys", "Post this purchase to the locality feed"] },
    { match: /^\/profile/, hints: ["How do I turn off showing my name?", "Show my name in purchase alerts", "Stop sharing my purchases", "Hide my name on posts"] },
    { match: /^\/locality\/feed/, hints: ["What did my neighbours just buy?", "Read my notifications", "Hide my name in purchase alerts"] },
    { match: /^\/(shop|vendors)/, hints: ["Cold brew under 500", "Open bakeries", "Cheapest sandals"] },
    { match: /^\/trending/, hints: ["What's trending in coffee?", "Who bought cold brew?"] },
    { match: /.*/, hints: ["Cold brew under 500", "What did my neighbours just buy?", "Who bought this?", "Reorder my last purchase", "Open bakeries", "What's trending?"] },
  ],
  vendor: [
    { match: /tab=products/, hints: ["Update stock for cold brew to 15", "Change price of cold brew to 170", "Toggle auto-ad on for millet cookies"] },
    { match: /tab=feedback/, hints: ["Read my latest customer reviews", "Summarize feedback on my top product"] },
    { match: /tab=orders/, hints: ["How many orders today?", "Which product has the most neighbour orders?"] },
    { match: /.*/, hints: ["How much ad spend did I save this week?", "Update stock for cold brew to 15", "Which product has the most neighbour orders?", "Read my latest customer reviews", "What's running low?"] },
  ],
  admin: [
    { match: /^\/admin\/dashboard/, hints: ["Read today's HSR Sector 2 KPIs", "Which vendor has the highest n-th order potential growth?", "How much ad spend did vendors save?"] },
    { match: /tab=moderation/, hints: ["Show flagged feed ads", "Hide ad 104", "Restore ad 104"] },
    { match: /tab=approvals/, hints: ["Approve pending vendor listings", "Any pending shops?"] },
    { match: /tab=voice/, hints: ["Show voice logs", "Give me today's summary"] },
    { match: /.*/, hints: ["Read today's HSR Sector 2 KPIs", "Open the KPI dashboard", "Give me today's HSR Layout Sector 2 summary", "How many organic purchase ads were created today?", "Show flagged feed ads", "Approve pending vendor listings"] },
  ],
};

export function hintsFor(role: HintRole, route: string): string[] {
  return (RULES[role] ?? RULES.guest).find((r) => r.match.test(route))?.hints ?? [];
}
