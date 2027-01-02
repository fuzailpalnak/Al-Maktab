import type { FlashListRef } from "@shopify/flash-list";
import { useCallback, useRef, useState } from "react";
import { useWindowDimensions } from "react-native";
import { targetOf, type Row } from "../study/model.ts";

/** A text is shown together with its title, if that stands right above. */
const withTitle = (rows: Row[], index: number) => (index && !rows[index - 1]!.unit ? index - 1 : index);

/** The pages of a book as one long list: where it opens, which rows are on the screen, and going to one. */
export function useBookList(rows: Row[], /** Key of a row, or (from a search) of a text */ start: string | null, onReached: (top: number, bottom: number) => void) {
  const { height } = useWindowDimensions(), list = useRef<FlashListRef<Row>>(null);
  const [first] = useState(() => { const i = rows.findIndex((r) => r.key === start); return Math.max(0, i >= 0 ? i : rows.findIndex((r) => targetOf(r) === start)); });
  const [begin] = useState(() => withTitle(rows, first));
  // where the list opens, now and when it comes back from the contents
  const place = useRef(begin), settling = useRef<number | null>(begin || null);
  /**
   * Goes to a row. The list guesses how high unseen rows are, and only the rows on screen have a place that
   * can be trusted: so reckon from those, by the heights known so far, and again until the row is on top.
   */
  const settle = useCallback(async (index: number, wait = 0) => {
    settling.current = index;
    for (let i = 0; i < 20 && settling.current === index; i++) {
      await new Promise((r) => setTimeout(r, i ? 40 : wait));
      const l = list.current;
      if (!l) break;
      const { startIndex: first, endIndex: last } = l.computeVisibleIndices();
      const seen = Math.min(Math.max(index, first), last), from = l.getLayout(seen);
      if (!from) break;
      let top = from.y;
      for (let k = index; k < seen; k++) top -= l.getLayout(k)?.height ?? 0;
      for (let k = seen; k < index; k++) top += l.getLayout(k)?.height ?? 0;
      if (seen === index && Math.abs(l.getAbsoluteLastScrollOffset() - l.getFirstItemOffset() - top) < 2) break;
      l.scrollToOffset({ offset: top, animated: false, skipFirstItemOffset: false });
    }
    if (settling.current === index) settling.current = null;
  }, []);
  const scrollBy = useCallback((by: number) => {
    const l = list.current;
    l?.scrollToOffset({ offset: l.getAbsoluteLastScrollOffset() - l.getFirstItemOffset() + by, animated: true, skipFirstItemOffset: false });
  }, []);
  /** Moves the page up when something that was opened reaches below what can be seen. */
  const reveal = useCallback((y: number, tall: number) => {
    const below = y + Math.min(tall, height * 0.4) - (height - 180);
    if (below > 0) scrollBy(below);
  }, [height, scrollBy]);
  /** The first row of which more than an edge can be seen. */
  const inSight = (): number => {
    const l = list.current;
    if (!l) return place.current;
    const { startIndex, endIndex } = l.computeVisibleIndices(), from = l.getAbsoluteLastScrollOffset() - l.getFirstItemOffset();
    for (let i = Math.max(0, startIndex); i <= endIndex; i++) { const at = l.getLayout(i); if (at && at.y + at.height - from > 72) return i; }
    return place.current;
  };
  const reached = (top: number, bottom: number) => { place.current = top; onReached(top, bottom); };
  return {
    first, reveal, scrollBy, inSight, go: settle,
    goWithTitle: useCallback((index: number, wait?: number) => settle(withTitle(rows, index), wait), [settle, rows]),
    /** Where to be when the list comes back */
    comeBackTo: (index: number) => { reached(index, index); settling.current = index || null; },
    props: {
      ref: list, data: rows, keyExtractor: (r: Row) => r.key, getItemType: (r: Row) => (r.unit ? r.unit.lang : "section"),
      initialScrollIndex: place.current, onLoad: () => { if (place.current) void settle(place.current, 120); }, // its own first scroll, by the guess, ends after 100 ms
      keyboardShouldPersistTaps: "handled" as const, contentContainerStyle: { paddingBottom: 160 },
      onViewableItemsChanged: ({ viewableItems }: { viewableItems: { index: number | null }[] }) => { const top = viewableItems[0]?.index; if (top != null && settling.current === null) reached(top, viewableItems.at(-1)?.index ?? top); },
    },
  };
}
