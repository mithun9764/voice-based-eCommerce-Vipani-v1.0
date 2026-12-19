/**
 * Commands for everyone: help, page navigation, stop, sign-out, and hands-free
 * sign-in / onboarding. Sign-in never bypasses the one-time-code flow: the server
 * only tells the browser which existing auth endpoint to call next.
 */
import type { VoiceUiAction } from "../../../types";
import { hintsFor } from "../../../utils/voiceHints";
import { ALL, type Audience, type VoiceCommand, type VoiceTurn } from "../types";

/** Spoken page names → routes, per role. */
const PAGES: Record<Audience, Array<[RegExp, string, string]>> = {
  guest: [
    [/^(login|log in|sign in|signin|account)$/, "/login", "sign-in"],
    [/^(home|start|welcome|landing)$/, "/", "home"],
    [/^(shop|products|catalogue|catalog|store)$/, "/shop", "shop"],
    [/^(feed|community|locality feed|neighbours|neighbors)$/, "/community", "community feed"],
    [/^(trending|local pulse|pulse)$/, "/trending", "trending"],
    [/^(shops|vendors|stores|directory|vendor directory)$/, "/vendors", "shop directory"],
    [/^(cart|basket)$/, "/cart", "cart"],
  ],
  customer: [
    [/^(home|start|for you)$/, "/home", "home"],
    [/^(shop|products|catalogue|catalog|store)$/, "/shop", "shop"],
    [/^(locality feed|live feed|live|notifications|alerts|my notifications|neighbour purchases|neighbor purchases)$/, "/locality/feed", "live locality feed"],
    [/^(feed|community|neighbourhood feed|neighbours|neighbors)$/, "/community", "community feed"],
    [/^(trending|trending buys|local pulse|pulse)$/, "/trending", "trending"],
    [/^(shops|vendors|stores|directory|vendor directory)$/, "/vendors", "shop directory"],
    [/^(cart|basket|my cart)$/, "/cart", "cart"],
    [/^(orders|purchases|order history|my orders)$/, "/orders", "orders"],
    [/^(profile|account|settings|privacy|privacy settings)$/, "/profile", "profile"],
    [/^(create post|new post|post|write a post)$/, "/post/new", "new post"],
    [/^(voice|assistant|voice assistant|chat)$/, "/voice", "voice assistant"],
  ],
  vendor: [
    [/^(dashboard|overview|home|analytics)$/, "/vendor", "dashboard"],
    [/^(products|inventory|stock|catalogue|my products)$/, "/vendor?tab=products", "products"],
    [/^(orders|sales|my orders)$/, "/vendor?tab=orders", "orders"],
    [/^(feedback|reviews|customer reviews)$/, "/vendor?tab=feedback", "feedback"],
    [/^(shop|shop profile|profile|settings|my shop)$/, "/vendor?tab=shop", "shop profile"],
  ],
  admin: [
    [/^(kpis?|kpi dashboard|analytics|analytics dashboard|growth|growth simulator)$/, "/admin/dashboard", "KPI dashboard"],
    [/^(dashboard|overview|home|metrics)$/, "/admin", "overview"],
    [/^(approvals|vendors|pending|pending vendors|shops)$/, "/admin?tab=approvals", "approvals"],
    [/^(catalogue|catalog|products)$/, "/admin?tab=catalogue", "catalogue"],
    [/^(moderation|ads|feed|cards|feed ads)$/, "/admin?tab=moderation", "moderation"],
    [/^(users|people|accounts)$/, "/admin?tab=users", "users"],
    [/^(voice logs|logs|voice|audit)$/, "/admin?tab=voice", "voice logs"],
    [/^(reset|demo reset|reset data)$/, "/admin?tab=reset", "reset"],
  ],
};

const DEMO_ACCOUNTS: Array<[RegExp, string]> = [
  [/\b(customer|shopper|buyer|neighbour|neighbor|ananya)\b/, "ananya@vipani.demo"],
  [/\b(vendor|seller|shop owner|shopkeeper|shop|kavya|cafe|coffee)\b/, "urbanbrew@vipani.demo"],
  [/\b(admin|administrator|moderator)\b/, "admin@vipani.demo"],
];

/** "ananya at vipani dot demo" → "ananya@vipani.demo" (from the raw transcript). */
function spokenEmail(raw: string): string | null {
  const m = raw.match(/(?:email(?: address)?(?: is)?|sign in with|log in with|login with|use)\s+(.+)$/i);
  if (!m) return null;
  const e = m[1].toLowerCase().trim()
    .replace(/\s+(at the rate|at)\s+/g, "@").replace(/\s+(dot|point)\s+/g, ".")
    .replace(/\s+(underscore)\s+/g, "_").replace(/\s+(dash|hyphen)\s+/g, "-")
    .replace(/[\s,]+/g, "").replace(/\.$/, "");
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null;
}

export const generalCommands: VoiceCommand[] = [
  {
    name: "stop",
    roles: ALL,
    patterns: [/^(stop|be quiet|quiet|shut up|silence|pause|that s all|thats all|nothing|never mind|nevermind|cancel)$/],
    handler: () => ({ intent: "stop", reply: "Okay.", actions: [{ type: "stop" }] }),
  },
  {
    name: "help",
    roles: ALL,
    patterns: [/^(help|help me|what can i (say|do|ask)|what can you do|what should i say|commands|how does this work|options)$/],
    handler: (_d, t) => {
      const hints = hintsFor(t.role, t.route).slice(0, 3);
      return { intent: "help", reply: `You can say things like: ${hints.map((h) => `“${h}”`).join(", ")}.` };
    },
  },
  {
    name: "greet",
    roles: ALL,
    patterns: [/^(hi|hello|hey|namaste|namaskara|good (morning|afternoon|evening))( vipani)?$/],
    handler: (_d, t) => ({
      intent: "greet",
      reply: `Hi${t.user ? ` ${t.user.name.split(" ")[0]}` : ""}! Try “${hintsFor(t.role, t.route)[0] ?? "what's trending"}”.`,
    }),
  },
  {
    name: "logout",
    roles: ["customer", "vendor", "admin"],
    patterns: [/^(log ?out|sign ?out|log me out|sign me out|logout)$/],
    handler: () => ({ intent: "logout", reply: "Signing you out. See you soon!", actions: [{ type: "logout" }] }),
  },
  {
    name: "navigate",
    roles: ALL,
    patterns: [/^(?:go|take me|navigate|switch|jump|open|show(?: me)?|back)(?: to| back to)?(?: the| my)? (.+?)(?: page| tab| screen| section)?$/],
    handler: (_d, t, m) => {
      const target = m[1].trim();
      const hit = PAGES[t.role].find(([re]) => re.test(target));
      if (!hit) return null;
      return { intent: "navigate", reply: `Opening ${hit[2]}.`, actions: [{ type: "navigate", to: hit[1] }] };
    },
  },
  /* ----- hands-free sign-in (guests) ----- */
  {
    name: "auth_demo",
    roles: ["guest"],
    patterns: [/\b(sign|log) ?(me )?in as\b/, /\buse the demo\b/, /\bdemo (customer|vendor|admin|shop|seller)( account)?\b/],
    handler: (d, t) => {
      if (t.user) return { intent: "auth_demo", reply: "You're already signed in. Say “log out” first." };
      const byName = d.ctx.store.read("users").find((u) => u.is_demo && new RegExp(`\\b${u.name.split(" ")[0].toLowerCase()}\\b`).test(t.text));
      const email = byName?.email ?? DEMO_ACCOUNTS.find(([re]) => re.test(t.text))?.[1];
      if (!email) return { intent: "auth_demo", status: "unrecognized", reply: "Say “sign in as the demo customer”, “demo vendor” or “demo admin”." };
      return { intent: "auth_demo", reply: "Signing you in with a demo one-time code.", actions: [{ type: "auth_demo", email }] };
    },
  },
  {
    name: "auth_email",
    roles: ["guest"],
    patterns: [/\b(my )?email( address)? is\b/, /\b(sign|log) ?in with\b/],
    handler: (_d, t) => {
      const email = spokenEmail(t.transcript);
      if (!email) return { intent: "auth_email", status: "unrecognized", reply: "I didn't catch the email. Say it like “ananya at vipani dot demo”." };
      return {
        intent: "auth_email", actions: [{ type: "navigate", to: "/login" }, { type: "auth_request_otp", email }],
        reply: "I've requested a one-time code. Read it back to me, like “my code is 1 2 3 4 5 6”.",
      };
    },
  },
  {
    name: "auth_code",
    roles: ["guest"],
    patterns: [/\b(code|otp|pin|one time code)\b.*?((?:\d\s?){6})/, /^((?:\d\s?){6})$/],
    handler: (_d, t) => {
      const code = (t.text.match(/((?:\d\s?){6})/)?.[1] ?? "").replace(/\s/g, "");
      if (code.length !== 6) return { intent: "auth_code", status: "unrecognized", reply: "Please read all six digits of the code." };
      return { intent: "auth_code", reply: "Checking your code.", actions: [{ type: "auth_verify", code }] };
    },
  },
  {
    name: "select_role",
    roles: ["guest"],
    patterns: [/\b(i m|i am|im|i want to be|sign me up as|continue as|join as|register as)( a| an)? (customer|shopper|buyer|neighbour|neighbor|resident|vendor|seller|shop owner|shopkeeper|merchant)\b/],
    handler: (_d, t: VoiceTurn, m) => {
      if (!t.user) return { intent: "select_role", reply: "Sign in first, for example “my email is ananya at vipani dot demo”.", actions: [{ type: "navigate", to: "/login" }] };
      const role = /vendor|seller|shop|merchant/.test(m[3]) ? "vendor" : "customer";
      const actions: VoiceUiAction[] = [{ type: "select_role", role }];
      return { intent: "select_role", actions, reply: role === "vendor" ? "Great, setting you up as a shop owner. Fill in your shop details next." : "Great, setting you up as a neighbour. Pick your interests next." };
    },
  },
];
