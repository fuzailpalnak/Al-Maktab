/**
 * When a text comes back. How well it is remembered is worked out by FSRS, the Free Spaced Repetition Scheduler, in
 * its sixth version: the seventh brings texts back within minutes, and here the smallest step is a day. One text has one
 * memory, whichever books print it. Pure: no storage, and the time is always given.
 */
import { FSRS6_DEFAULT_WEIGHTS, FSRS6Model } from "ts-fsrs/models/fsrs-6";

/** Texts in one round and, unless more are due, in one day: as many as the star has points. */
export const ROUND = 8;
/** A text comes back when it would still be remembered nine times out of ten, and at the latest after a year. */
const REMEMBERED = 0.9, LONGEST = 365;
const model = FSRS6Model.create({ config: { weights: [...FSRS6_DEFAULT_WEIGHTS], enableShortTerm: false, numRelearningSteps: 0 } });

export const ANSWERS = ["forgot", "effort", "knew"] as const;
export type Answer = (typeof ANSWERS)[number];
/** As FSRS counts them: again, hard, good. Its fourth, easy, is not asked. */
export const GRADE: Record<Answer, 1 | 2 | 3> = { forgot: 1, effort: 2, knew: 3 };

/** What is known of a text that was revised. Days are counted from 1970 in the time of the phone, so that a day ends at midnight here. */
export interface Memory { /** Days until it would be remembered only nine times out of ten */ stability: number; /** 1 to 10 */ difficulty: number; lastAt: number; dueDay: number; /** How often it was asked */ reps: number }

export const dayOf = (at: number): number => { const d = new Date(at); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000; };

/** The memory of a text after this answer. A better answer always waits at least a day longer, up to the longest. */
export function after(before: Memory | null, answer: Answer, now: number): Memory {
  const day = dayOf(now), elapsedDays = before ? Math.max(0, day - dayOf(before.lastAt)) : 0;
  const states = ANSWERS.map((a) => model.step({ memoryState: before && { stability: before.stability, difficulty: before.difficulty }, rating: GRADE[a], elapsedDays }));
  const waits = states.map((s) => model.nextInterval(s, REMEMBERED));
  for (let i = 1; i < waits.length; i++) waits[i] = Math.max(waits[i]!, waits[i - 1]! + 1);
  const at = ANSWERS.indexOf(answer), { stability, difficulty } = states[at]!;
  return { stability, difficulty, lastAt: now, dueDay: day + Math.min(LONGEST, waits[at]!), reps: (before?.reps ?? 0) + 1 };
}

/** A text with notes, as the plan sees it. `newest` is when the last note on it was written. */
export interface Standing { target: string; oldest: number; newest: number; memory: Memory | null }
export interface Plan<T extends Standing> {
  /** Revised today already */ done: number;
  /** For today: all that are due, and new ones as long as the day has room */ texts: T[];
  /** New ones that the day has no room for, the oldest first */ fresh: T[];
  /** Not due yet, the soonest first, and last those revised today */ later: T[];
  /** Once today's are done: the day the next ones come, and how many */ next: { day: number; texts: number } | null;
}
const byAge = (a: Standing, b: Standing) => a.oldest - b.oldest || (a.target < b.target ? -1 : 1);
const bySoon = (a: Standing, b: Standing) => a.memory!.dueDay - b.memory!.dueDay || a.memory!.lastAt - b.memory!.lastAt || (a.target < b.target ? -1 : 1);
/** Due are those whose day has come, and those with a note newer than their last answer. */
const isDue = (t: Standing, day: number) => !!t.memory && (t.memory.dueDay <= day || t.newest > t.memory.lastAt);
/** Answered today: to ask again is only practice, and changes nothing. */
export const isPractice = (t: Standing, now: number) => !!t.memory && dayOf(t.memory.lastAt) === dayOf(now) && !isDue(t, dayOf(now));

/** New texts only fill up the day: so it stays near one round, however many notes there are. */
export function planOf<T extends Standing>(all: T[], now: number): Plan<T> {
  const day = dayOf(now), due = all.filter((t) => isDue(t, day)).sort(bySoon), fresh = all.filter((t) => !t.memory).sort(byAge);
  const seen = all.filter((t) => t.memory && !isDue(t, day)), today = seen.filter((t) => dayOf(t.memory!.lastAt) === day), done = today.length;
  const room = Math.min(fresh.length, Math.max(0, ROUND - due.length - done)), left = fresh.slice(room);
  const on = (d: number) => seen.filter((t) => t.memory!.dueDay === d).length;
  const tomorrow = on(day + 1) + Math.min(left.length, Math.max(0, ROUND - on(day + 1)));
  const soonest = seen.length ? seen.reduce((least, t) => Math.min(least, t.memory!.dueDay), Infinity) : null;
  return {
    done, texts: [...due, ...fresh.slice(0, room)], fresh: left,
    later: [...seen.filter((t) => dayOf(t.memory!.lastAt) !== day).sort(bySoon), ...today.sort(bySoon)],
    next: tomorrow ? { day: day + 1, texts: tomorrow } : soonest === null ? null : { day: soonest, texts: on(soonest) },
  };
}
/** The texts of one round: today's, and when there are none of those, more: new ones first, then ahead of time. */
export function roundOf<T extends Standing>(plan: Pick<Plan<T>, "texts" | "fresh" | "later">): T[] {
  return (plan.texts.length ? plan.texts : [...plan.fresh, ...plan.later]).slice(0, ROUND);
}
