/** The hadith the app is learned on, as "Hayaat-e-Tayyibah" prints it. */
import type { StudyUnit } from "@almaktab/contracts";

export const LESSON: StudyUnit = {
  key: "lesson", lang: "ar", verse: null, page: 1, reference: null, translations: [], footnotes: [], books: [],
  lines: [{ text: "اِنَّمَا الاَعْمَالُ بِالنِّيَّاتِ، وَاِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى.", quiet: false }],
};
/** The section it stands in: words of a title are tapped like those of a text. */
export const LESSON_TITLE = "اخلاصِ نیت";
export const LESSON_WORD = 2;
export const LESSON_NOTE = { who: "Bilal", by: "Ustadh Bilal, this week", body: "With بِ: deeds are tied to their intentions." };
