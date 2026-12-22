/**
 * The extractor counts offsets in Unicode code points, JavaScript in UTF-16 units. They differ only
 * after a character outside the basic plane (an emoji, say), so the common case costs one scan.
 */
export function utf16Offsets(text: string): (offset: number) => number {
  if (!/[\ud800-\udbff]/.test(text)) return (offset) => offset;
  const units: number[] = [];
  let at = 0;
  for (const ch of text) {
    units.push(at);
    at += ch.length;
  }
  return (offset) => units[offset] ?? at;
}
