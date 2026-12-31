import { covers, rubric, type Tones } from "./theme.ts";

/** Where books come from. Each has its colour, on the choice between them and over its own books, so that it is always clear which one is open. */
export type From = "abu-zaid" | "shamela";
export const LIBRARIES: Record<From, { arabic: string; english: string; tones: Tones; /** In its search field */ find: string }> = {
  "abu-zaid": { arabic: "مكتبة أبي زيد", english: "Library of Sheikh Abu Zaid", tones: rubric, find: "Find a book" },
  shamela: { arabic: "المكتبة الشاملة", english: "Shamela Library", tones: covers[3]!, find: "Name of the book, in Arabic" },
};
