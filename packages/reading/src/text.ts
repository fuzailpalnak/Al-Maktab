/** Without harakat. Offsets no longer fit afterwards: cut the text first. */
export const withoutHarakat = (text: string) => text.replace(/[\u064B-\u0652\u0670]/g, "");

export const withoutBullet = (text: string) => text.replace(/^[•●▪◦*\p{So}\s]+(?=\S)/u, "");

/** A short line that only introduces what follows, or only says where it is from. */
export const isQuiet = (text: string) => text.length < 60 && (/:\s*$/.test(text) || /^\s*[[(]/.test(text));
