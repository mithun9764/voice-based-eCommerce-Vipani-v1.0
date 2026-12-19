/** Time helpers. Vipani operates in Bengaluru, so "open now" is evaluated in IST (UTC+05:30). */
import type { OpeningHours } from "../types";

export const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MIN = 330;

export function toIst(date: Date): { day: number; minutes: number; ymd: string } {
  const ist = new Date(date.getTime() + IST_OFFSET_MIN * 60_000);
  return {
    day: ist.getUTCDay(),
    minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
    ymd: ist.toISOString().slice(0, 10),
  };
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

export function isOpenAt(hours: OpeningHours, date: Date): boolean {
  const { day, minutes } = toIst(date);
  if (!hours.days.includes(day)) return false;
  const open = toMin(hours.open);
  const close = toMin(hours.close);
  return close > open ? minutes >= open && minutes < close : minutes >= open || minutes < close;
}

export function isValidHHMM(v: unknown): v is string {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

export function daysAgo(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}
