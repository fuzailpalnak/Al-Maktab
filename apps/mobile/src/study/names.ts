import type { StudyBook, StudySection, StudyUnit, Title } from "@almaktab/contracts";
import type { Kind } from "./model.ts";
import { withoutBullet } from "@almaktab/reading";

export const SURAHS = "Al-Fatihah,Al-Baqarah,Aal-Imran,An-Nisa,Al-Ma'idah,Al-An'am,Al-A'raf,Al-Anfal,At-Tawbah,Yunus,Hud,Yusuf,Ar-Ra'd,Ibrahim,Al-Hijr,An-Nahl,Al-Isra,Al-Kahf,Maryam,Ta-Ha,Al-Anbiya,Al-Hajj,Al-Mu'minun,An-Nur,Al-Furqan,Ash-Shu'ara,An-Naml,Al-Qasas,Al-Ankabut,Ar-Rum,Luqman,As-Sajdah,Al-Ahzab,Saba,Fatir,Ya-Sin,As-Saffat,Sad,Az-Zumar,Ghafir,Fussilat,Ash-Shura,Az-Zukhruf,Ad-Dukhan,Al-Jathiyah,Al-Ahqaf,Muhammad,Al-Fath,Al-Hujurat,Qaf,Adh-Dhariyat,At-Tur,An-Najm,Al-Qamar,Ar-Rahman,Al-Waqi'ah,Al-Hadid,Al-Mujadilah,Al-Hashr,Al-Mumtahanah,As-Saff,Al-Jumu'ah,Al-Munafiqun,At-Taghabun,At-Talaq,At-Tahrim,Al-Mulk,Al-Qalam,Al-Haqqah,Al-Ma'arij,Nuh,Al-Jinn,Al-Muzzammil,Al-Muddaththir,Al-Qiyamah,Al-Insan,Al-Mursalat,An-Naba,An-Nazi'at,Abasa,At-Takwir,Al-Infitar,Al-Mutaffifin,Al-Inshiqaq,Al-Buruj,At-Tariq,Al-A'la,Al-Ghashiyah,Al-Fajr,Al-Balad,Ash-Shams,Al-Layl,Ad-Duha,Ash-Sharh,At-Tin,Al-Alaq,Al-Qadr,Al-Bayyinah,Az-Zalzalah,Al-Adiyat,Al-Qari'ah,At-Takathur,Al-Asr,Al-Humazah,Al-Fil,Quraysh,Al-Ma'un,Al-Kawthar,Al-Kafirun,An-Nasr,Al-Masad,Al-Ikhlas,Al-Falaq,An-Nas".split(",");

export interface Script { text: string; lang: "ur" | "ar" }
/** The title in its own script and in Roman letters, with the number printed before it apart. */
export function titleOf(title: Title, name = ""): { no: string; script: Script | null; roman: string } {
  const numbered = /^\s*([\d٠-٩۰-۹]{1,3})\s*[.۔)\-:]\s*/;
  const text = withoutBullet(title.ur ?? title.ar ?? ""), roman = withoutBullet(title.roman ?? "");
  const no = (numbered.exec(text) ?? numbered.exec(roman))?.[1] ?? "";
  const own = text.replace(numbered, "") || (/\p{Script=Arabic}/u.test(name) ? name : "");
  return {
    no: no.replace(/[٠-٩۰-۹]/g, (d) => String(d.codePointAt(0)! & 0xf)),
    script: own ? { text: own, lang: title.ur || !title.ar ? "ur" : "ar" } : null,
    roman: roman.replace(numbered, "") || (own ? "" : name),
  };
}
export const plainTitle = (title: Title, name = "") => { const t = titleOf(title, name); return t.roman || t.script?.text || name; };

export function verseName({ verse }: Pick<StudyUnit, "verse">): string | null {
  if (!verse) return null;
  return `${SURAHS[verse.surah - 1]} ${verse.ayahFrom}${verse.ayahTo > verse.ayahFrom ? `–${verse.ayahTo}` : ""}`;
}
/** What a text is called where it stands without its book. */
export function textName(unit: Pick<StudyUnit, "verse" | "lang">, kinds: Kind[]): string {
  const verse = verseName(unit), own = kinds[0] === "hadith" ? "Hadith" : unit.lang === "ar" ? "Saying" : "Text";
  return verse ?? (kinds[0] === "quran" ? "Verse" : kinds.includes("quran") ? `${own} with a verse` : own);
}
/** What a section is called. The first pages stand under no title of their own: they go by the book's. */
export function sectionTitle(book: Pick<StudyBook, "title" | "name">, section: StudySection): ReturnType<typeof titleOf> {
  const own = titleOf(section.title);
  return own.script || own.roman ? own : titleOf(book.title, book.name);
}
/** How a list names what a note is on. */
export const headingOf = (title: ReturnType<typeof titleOf>, unit: StudyUnit | null) =>
  unit ? verseName(unit) ?? (unit.lines.find((l) => !l.quiet) ?? unit.lines[0])!.text.split(" ").slice(0, 8).join(" ") : title.roman || title.script?.text || "";
export const nounOf = (unit: StudyUnit | null) => (!unit ? "section" : unit.verse ? "verse" : unit.lang === "ar" ? "text" : "paragraph");

/** Who mentioned a text: of someone who studies alone, nobody did. */
export const isAlone = (teachers: string[]) => teachers.every((t) => t === "On my own");

export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
/** How many notes were taken here, and how many only stand here as references. */
export const countBoth = (notes: number, references: number) => [notes || !references ? count(notes, "note") : "", references ? count(references, "reference") : ""].filter(Boolean).join(", ");
const MONTHS = "January February March April May June July August September October November December".split(" ");
export const month = (at: number) => { const d = new Date(at); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
export const day = (at: number) => { const d = new Date(at); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const DAYS = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
/** The day, the date and the time, with the hours as the phone shows them. */
export const stamp = (at: number, locale?: string) => `${DAYS[new Date(at).getDay()]}, ${day(at)}, ${new Date(at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })}`;
/** How long ago, as closely as it matters. */
export function when(at: number, now = Date.now()): string {
  const d = new Date(at), today = new Date(now), days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : d.getFullYear() === today.getFullYear() ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : month(at);
}
/** How long until a text comes back, as closely as it matters. */
export const inDays = (n: number) => (n <= 1 ? "Tomorrow" : n < 14 ? `${n} days` : n < 60 ? `${Math.round(n / 7)} weeks` : n < 360 ? `${Math.round(n / 30)} months` : "1 year");
/** The same within a sentence; both days are counted from 1970. */
export const onDay = (day: number, today: number) => (day - today <= 1 ? "tomorrow" : day - today < 7 ? `on ${DAYS[new Date(day * 864e5).getUTCDay()]}` : `in ${inDays(day - today)}`);
/** Stands where the name of a book would, until the book has followed its notes. */
export const AWAY = "A book not on this phone yet";
/** Stands where a professor's name would, for someone who studies alone. */
export const ALONE = "On my own";
/** Two names in full; of more, the first and how many others. */
export const namesOf = (teachers: string[]) => (teachers.length > 2 ? `${teachers[0]} and ${teachers.length - 1} others` : teachers.join(" and "));
export const under = (teachers: string[]) => {
  const others = teachers.filter((t) => t !== ALONE), alone = others.length < teachers.length;
  return !others.length ? ALONE : `Under ${namesOf(others)}${alone ? ", and on my own" : ""}`;
};
/** Names are the same however they were typed. */
export const sameName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
/** The day of a lesson; the year only when it is another one. */
export const dayOf = (at: number, now = Date.now()) => {
  const d = new Date(at), days = when(at, now);
  return days === "Today" || days === "Yesterday" ? days.toLowerCase() : d.getFullYear() === new Date(now).getFullYear() ? `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}` : day(at);
};
export const initial = (professor: string) => professor === ALONE ? "Me" : [...(professor.trim().split(/\s+/).at(-1) ?? "")][0]?.toUpperCase() ?? "?";
