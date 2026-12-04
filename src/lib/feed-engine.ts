// Client-side AI feed engine: picks scheme-of-work topics per device, asks the server for one post at a time,
// and saves every post on the phone (localStorage) so the feed stays readable offline.
import type { Level } from "@/lib/nexus-data";
import type { Icon, Lesson } from "@/lib/lessons";
import { topicsFor } from "@/lib/scheme";

export type StoredPost = Lesson & { ai: true; hook: string; steps: string[]; example: string; at: number; courseTitle: string; say?: string | undefined };
export type CachedQuizQuestion = { q: string; options: string[]; answer: number; why: string };

export const DAILY_CAP = 20; // posts generated per device per day (5 Groq keys ≈ 5,000/day shared by everyone)
export const SESSION_BATCH = 3;

const key = (level: Level, course: string) => `nexus.posts.v2.${level}.${course}`;
const quizKey = (lessonId: string, difficulty: "easy" | "medium" | "hard") => `nexus.quiz.v1.${encodeURIComponent(lessonId)}.${difficulty}`;
const ICONS: Icon[] = ["cpu", "flask", "atom", "sigma", "book", "cog", "building", "dna"];

/** Calendar day in the students' local academic timezone, Nigeria (WAT). */
export function dayKeyWAT(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Show the stored publication time, never an invented relative-minute fallback. */
export function formatFeedDate(at: number | undefined): string {
  if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) return "Date unavailable";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("day")} ${part("month")} ${part("year")} · ${part("hour")}:${part("minute")} WAT`;
}

export function saveQuiz(lessonId: string, difficulty: "easy" | "medium" | "hard", questions: CachedQuizQuestion[]) {
  try { localStorage.setItem(quizKey(lessonId, difficulty), JSON.stringify(questions)); } catch { /* best-effort offline cache */ }
}

export function loadQuiz(lessonId: string, difficulty: "easy" | "medium" | "hard"): CachedQuizQuestion[] {
  try {
    const value = JSON.parse(localStorage.getItem(quizKey(lessonId, difficulty)) || "null") as CachedQuizQuestion[] | null;
    if (!Array.isArray(value) || value.length !== 4) return [];
    return value.every((q) => typeof q.q === "string" && Array.isArray(q.options) && q.options.length === 4 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4 && typeof q.why === "string") ? value : [];
  } catch { return []; }
}

export function loadPosts(level: Level, course: string): StoredPost[] {
  try { return JSON.parse(localStorage.getItem(key(level, course)) || "[]") as StoredPost[]; } catch { return []; }
}
export function savePosts(level: Level, course: string, posts: StoredPost[]) {
  try { localStorage.setItem(key(level, course), JSON.stringify(posts.slice(0, 60))); } catch { /* storage full: keep in memory */ }
}


/** Budget check: returns how many more posts this device may generate today. */
export function remainingToday(now = new Date()): number {
  const day = dayKeyWAT(now);
  try {
    const b = JSON.parse(localStorage.getItem("nexus.budget") || "{}") as { day?: string; n?: number };
    return b.day === day ? Math.max(0, DAILY_CAP - (b.n ?? 0)) : DAILY_CAP;
  } catch { return DAILY_CAP; }
}
export function spendOne(now = new Date()) {
  const day = dayKeyWAT(now);
  const left = remainingToday(now);
  localStorage.setItem("nexus.budget", JSON.stringify({ day, n: DAILY_CAP - left + 1 }));
}

/** True when this device already generated a lesson today: the feed writes at most one fresh AI lesson per day. */
export function postedToday(now = new Date(), posts: { at: number }[]): boolean {
  const day = dayKeyWAT(now);
  return posts.some((p) => Number.isFinite(p.at) && dayKeyWAT(new Date(p.at)) === day);
}

/** Today's topic: moves forward one scheme-of-work topic per calendar day, same for every coursemate; skips topics already saved. */
export function nextTopic(level: Level, course: string, faculty: string, used: Set<string>, now = new Date()) {
  const all = topicsFor(level, course, faculty);
  if (!all.length) return null;
  const start = Math.floor(Date.parse(`${dayKeyWAT(now)}T00:00:00Z`) / 86400000) % all.length;
  for (let i = 0; i < all.length; i++) {
    const t = all[(start + i) % all.length]!;
    if (!used.has(`${t.code}:${t.topic}`)) return t;
  }
  return all[(start + used.size) % all.length]!; // all covered: revise
}

export function toStored(p: { title: string; hook: string; body: string; steps: string[]; example: string; trick: string; trap: string; points: string[]; say?: string | undefined }, t: { code: string; courseTitle: string; topic: string }, id?: string, at?: number): StoredPost {
  const h = [...t.code].reduce((a, c) => a + c.charCodeAt(0), 0);
  return {
    id: id ?? `ai-${Date.now().toString(36)}`, ai: true, say: p.say, code: t.code, tag: t.topic, courseTitle: t.courseTitle,
    title: p.title, hook: p.hook, body: p.body, steps: p.steps, example: p.example, trick: p.trick, trap: p.trap,
    points: (p.points.filter((x) => x.trim().length > 3 && x.length < 90 && !/^say\b/i.test(x.trim())).slice(0, 3).length ? p.points.filter((x) => x.trim().length > 3 && x.length < 90 && !/^say\b/i.test(x.trim())).slice(0, 3) : [t.topic]), hue: (h * 37) % 360, icon: ICONS[h % ICONS.length]!, at: at ?? Date.now(),
  };
}

/** Merge server lessons with saved ones: no duplicate ids or topics, newest first. */
export function mergePosts(a: StoredPost[], b: StoredPost[]): StoredPost[] {
  const seen = new Set<string>(); const out: StoredPost[] = [];
  for (const p of [...a, ...b].sort((x, y) => y.at - x.at)) {
    const k = `${p.code}:${p.tag}`;
    if (seen.has(p.id) || seen.has(k)) continue;
    seen.add(p.id); seen.add(k); out.push(p);
  }
  return out;
}
