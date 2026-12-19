/** Catalogue taxonomy shared by client and server. Extend here to add categories. */
export const CATEGORIES = [
  "Grocery & Essentials",
  "Household",
  "Footwear",
  "Coffee & Snacks",
  "Organic",
  "Electronics & Accessories",
  "Stationery & Books",
  "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const formatInr = (n: number) =>
  `₹${n.toLocaleString("en-IN", { maximumFractionDigits: n % 1 === 0 ? 0 : 2, minimumFractionDigits: n % 1 === 0 ? 0 : 2 })}`;

export const DEMO_DISCLAIMER = "Demonstration data — fictional businesses, people and purchases. No real payments.";
