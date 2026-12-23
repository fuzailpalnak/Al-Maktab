import type { Page } from "@almaktab/contracts";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getPages } from "../api.ts";

const WINDOW = 6;

/** Pages of one book, loaded a few at a time from `start` onwards, and backwards on request. */
export function usePages(bookId: number, start: number, pageCount: number) {
  const [pages, setPages] = useState<Page[]>([]);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const edition = useRef<number | null>(null);
  const generation = useRef(0);
  const grewUpFrom = useRef<number | null>(null);

  const load = useCallback(async (from: number, limit: number, where: "start" | "after" | "before") => {
    if (busy.current && where !== "start") return;
    busy.current = true;
    const mine = where === "start" ? ++generation.current : generation.current;
    setFailed(false);
    try {
      const got = await getPages(bookId, from, limit);
      if (mine !== generation.current) return;
      // the book was extracted again while it was open: ids of old and new pages do not mix
      if (edition.current !== null && edition.current !== got.edition) { window.location.reload(); return; }
      edition.current = got.edition;
      if (where === "before") grewUpFrom.current = document.documentElement.scrollHeight;
      setPages((old) => (where === "start" ? got.pages : where === "after" ? [...old, ...got.pages] : [...got.pages, ...old]));
    } catch {
      if (mine === generation.current) setFailed(true);
    } finally {
      if (mine === generation.current) busy.current = false;
    }
  }, [bookId]);

  useEffect(() => {
    setPages([]);
    void load(start, WINDOW, "start");
    return () => { generation.current++; };
  }, [load, start]);

  // pages added above must not push away the line being read
  useLayoutEffect(() => {
    if (grewUpFrom.current === null) return;
    window.scrollBy({ top: document.documentElement.scrollHeight - grewUpFrom.current, behavior: "instant" });
    grewUpFrom.current = null;
  }, [pages]);

  const first = pages[0]?.page ?? start;
  const last = pages.at(-1)?.page ?? start - 1;
  return {
    pages, failed, first, last,
    more: () => { if (last < pageCount) void load(last + 1, WINDOW, pages.length ? "after" : "start"); },
    before: () => {
      const from = Math.max(1, first - WINDOW);
      if (from < first) void load(from, first - from, "before");
    },
  };
}
