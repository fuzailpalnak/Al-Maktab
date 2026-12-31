import { memo, useCallback, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import { useRecyclingState } from "@shopify/flash-list";
import type { StudyUnit } from "@almaktab/contracts";
import { bare, wordsOf, wordsOfLine, type Range } from "../study/model.ts";
import { Icon, T } from "./parts.tsx";
import { script, useColor } from "./theme.ts";

interface Box { x: number; y: number; w: number; h: number }
/** How the words look: tinted where there are notes while studying, underlined while writing. */
export interface Look { noted: boolean[]; whole: boolean; lit: Range | null; /** What is lit stands out from the other notes */ strong?: boolean; /** Words that a new highlight begins at, though the one before is noted too */ breaks?: boolean[]; /** This text is the one being studied */ now?: boolean; studying: boolean }
/** One line as printed, and how it is set. */
export interface Line { text: string; size: number; bold?: boolean; tone: string }
/** The number of a footnote, standing after its word. */
interface Mark { note: number; no: string; open: boolean }

interface Hands {
  look: Look;
  onTap: (word: number) => void;
  /** A finger slides over words; `done` when it is lifted. Not given while studying. */
  onSlide?: (range: Range, done: boolean) => void;
}
interface WordsProps extends Hands { lines: Line[]; lang: string; center?: boolean; header?: boolean; marks?: Map<number, Mark[]>; onMark?: (note: number) => void }

/** Room beside each word. The edges of a text stand out by as much, so that its letters end where other text does. */
const roomOf = (rtl: boolean) => (rtl ? 3.5 : 2.5);

/**
 * Words that can be tapped and slid over: of a text or of a title. A sideways slide selects and an up or down one
 * scrolls, so the two never fight. Each word is a view of its own: that is how the finger finds it.
 */
export function Words({ lines: printed, lang, look, onTap, onSlide, center, header, marks, onMark }: WordsProps) {
  const color = useColor();
  const lines = useMemo(() => {
    let at = 0;
    return printed.map((l) => ({ ...l, words: wordsOfLine(l.text).map((text) => ({ text, at: at++ })) }));
  }, [printed]);
  const total = lines.reduce((n, l) => n + l.words.length, 0);
  const lineBoxes = useRef<Record<number, Box>>({}), wordBoxes = useRef<Record<number, Box & { line: number }>>({});
  const markBoxes = useRef<Record<string, { x: number; w: number }>>({});
  const wordAt = (x: number, y: number): number | null => {
    let best: number | null = null, distance = 28; // a finger between two words means the nearer one
    for (const key in wordBoxes.current) {
      const b = wordBoxes.current[key]!, line = lineBoxes.current[b.line];
      if (!line || Number(key) >= total) continue; // the list uses this view again for other texts: longer ones leave boxes behind
      const left = line.x + b.x, top = line.y + b.y;
      const dx = Math.max(left - x, 0, x - left - b.w), dy = Math.max(top - y, 0, y - top - b.h);
      const d = dx + dy * 2;
      if (d < distance) { best = Number(key); distance = d; }
    }
    return best;
  };
  /** The footnote whose number is under the finger. */
  const markAt = (x: number, word: number): number | null => {
    const b = wordBoxes.current[word]!, left = x - lineBoxes.current[b.line]!.x - b.x;
    return marks?.get(word)?.find(({ note }) => { const m = markBoxes.current[`${word}/${note}`]; return m && left >= m.x - 4 && left <= m.x + m.w + 4; })?.note ?? null;
  };
  const down = useRef<number | null>(null);
  const slide = useRef<{ start: number; last: number } | null>(null);
  const range = (): Range => ({ from: Math.min(slide.current!.start, slide.current!.last), to: Math.max(slide.current!.start, slide.current!.last) });
  const pan = usePanGesture({
    runOnJS: true, enabled: !!onSlide, activeOffsetX: [-10, 10], failOffsetY: [-14, 14],
    // by the time it counts as a slide the finger has moved: the word it came down on is the first
    onBegin: (e) => { down.current = wordAt(e.x, e.y); },
    onActivate: (e) => {
      if (down.current === null) return;
      slide.current = { start: down.current, last: wordAt(e.x, e.y) ?? down.current };
      onSlide?.(range(), false);
    },
    onUpdate: (e) => {
      const word = slide.current && wordAt(e.x, e.y);
      if (!slide.current || word === null || word === slide.current.last) return;
      slide.current.last = word;
      onSlide?.(range(), false);
    },
    onFinalize: () => {
      if (slide.current) onSlide?.(range(), true);
      slide.current = null;
    },
  });
  const tap = useTapGesture({ runOnJS: true, maxDistance: 10, onActivate: (e) => { const word = wordAt(e.x, e.y); if (word === null) return; const mark = markAt(e.x, word); if (mark === null) onTap(word); else onMark?.(mark); } });
  const gesture = useExclusiveGestures(pan, tap);

  const isLit = (at: number) => !!look.lit && at >= look.lit.from && at <= look.lit.to;
  const fillOf = (at: number) => (isLit(at) && look.strong ? color.accent : look.now && look.noted[at] ? color.markedNow : isLit(at) || (look.studying && look.noted[at]) ? color.marked : look.studying && look.whole ? color.markedWhole : "transparent");
  const rtl = lang !== "en", room = roomOf(rtl);
  return (
    <GestureDetector gesture={gesture} touchAction="pan-y" userSelect="none">
      <View collapsable={false} accessible accessibilityLabel={lines.map((l) => l.text).join(" ")} {...(header && { accessibilityRole: "header" })} testID={header ? "title" : "unit"} style={{ marginHorizontal: -room }}>
        {lines.map((line, i) => (
          <View key={i} style={{ flexDirection: rtl ? "row-reverse" : "row", flexWrap: "wrap", justifyContent: center ? "center" : "flex-start" }}
            onLayout={({ nativeEvent: { layout: l } }) => { lineBoxes.current[i] = { x: l.x, y: l.y, w: l.width, h: l.height }; }}>
            {line.words.map(({ text, at }, nth) => {
              const lit = isLit(at), noted = look.noted[at], fill = fillOf(at), own = marks?.get(at);
              // a highlight is round where it begins and where it ends
              const starts = nth === 0 || look.breaks?.[at] || fillOf(at - 1) !== fill ? 8 : 0, ends = nth === line.words.length - 1 || look.breaks?.[at + 1] || fillOf(at + 1) !== fill ? 8 : 0, [left, right] = rtl ? [ends, starts] : [starts, ends];
              return (
                <View key={at} style={{ flexDirection: rtl ? "row-reverse" : "row", backgroundColor: fill, paddingHorizontal: room, borderTopLeftRadius: left, borderBottomLeftRadius: left, borderTopRightRadius: right, borderBottomRightRadius: right }}
                  onLayout={({ nativeEvent: { layout: l } }) => { wordBoxes.current[at] = { x: l.x, y: l.y, w: l.width, h: l.height, line: i }; }}>
                  <Text style={[script(lang, line.size, line.bold), { color: lit && look.strong ? color.onChoice : lit || own?.some((m) => m.open) ? color.accent : line.tone }]}>{text}</Text>
                  {own?.map((m) => (
                    <View key={m.note} testID="mark" style={{ marginHorizontal: 3, marginTop: Math.round(line.size * (lang === "ur" ? 0.5 : 0.3)) }} onLayout={({ nativeEvent: { layout: l } }) => { markBoxes.current[`${at}/${m.note}`] = { x: l.x, w: l.width }; }}>
                      <Badge no={m.no} open={m.open} />
                    </View>
                  ))}
                  {!look.studying && noted && <View style={{ position: "absolute", left: 2, right: 2, bottom: lang === "ar" ? 3 : 1, height: 2, backgroundColor: color.accent }} />}
                </View>
              );
            })}
          </View>
        ))}
      </View>
    </GestureDetector>
  );
}

/** The number of a footnote: the same after its word and before the footnote itself. */
function Badge({ no, open }: { no: string; open: boolean }) {
  const color = useColor();
  return (
    <View style={{ minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: open ? color.accent : color.accentTint }}>
      <T as="smallStrong" style={{ fontSize: 12, lineHeight: 16 }} tone={open ? color.onChoice : color.accent}>{no}</T>
    </View>
  );
}

interface Props extends Hands {
  unit: StudyUnit;
  shown: { ur: boolean; en: boolean };
  /** How much larger than usual */
  scale?: number;
  /** Printed on the cover: in the middle, and the first of it large. */
  cover?: "title" | "under";
  /** A footnote was opened: where it stands on the screen, so that it can be brought into view. */
  onReveal?: (y: number, height: number) => void;
}
export const UnitText = memo(function UnitText({ unit, look, onTap, onSlide, shown, scale = 1, cover, onReveal }: Props) {
  const color = useColor(), { lang, footnotes } = unit, rtl = lang !== "en";
  const lines = useMemo(() => unit.lines.map((l, i): Line => {
    const usual = lang === "ar" ? (l.quiet ? 20 : 25) : lang === "ur" ? 18 : 17, large = cover === "title" && i === 0;
    const size = large ? (l.text.length > 40 ? 22 : 30) : cover ? Math.min(usual, 18) : usual;
    return { text: l.text, size: Math.round(size * scale), bold: large, tone: large || (!cover && !l.quiet) ? color.ink : color.soft };
  }), [unit, lang, cover, scale, color]);
  const [open, setOpen] = useRecyclingState<readonly number[]>([], [unit]);
  const toggle = useCallback((i: number) => setOpen((now) => (now.includes(i) ? now.filter((x) => x !== i) : [...now, i])), [setOpen]);
  const notes = useMemo(() => numbered(unit), [unit]);
  const marks = useMemo(() => {
    const at = new Map<number, Mark[]>();
    notes.forEach(({ no, word }, note) => { if (word !== null) at.set(word, [...at.get(word) ?? [], { note, no, open: open.includes(note) }]); });
    return at;
  }, [notes, open]);
  return (
    <View style={{ gap: 4 }}>
      <Words lines={lines} lang={lang} look={look} onTap={onTap} {...(onSlide && { onSlide })} center={!!cover} marks={marks} onMark={toggle} />
      {!!unit.reference && <Text style={[script(lang === "ur" ? "ur" : rtl ? "ar" : "en", rtl && lang !== "ur" ? 15 : 13), { color: color.soft }, cover && { textAlign: "center" }]}>{unit.reference}</Text>}
      {unit.translations.filter((t) => (t.lang === "ur" ? shown.ur : shown.en)).map((t) => (
        <Text key={t.lang} style={[script(t.lang, Math.round((t.lang === "ur" ? 16 : 15) * scale)), { color: color.soft, paddingTop: 8 }]}>{t.text}</Text>
      ))}
      {footnotes.length > 0 && <Footnotes notes={notes} unit={unit} open={open} onToggle={toggle} scale={scale} {...(onReveal && { onReveal })} />}
    </View>
  );
});

interface Numbered { no: string; word: number | null; /** That word, without the punctuation around it */ on: string }
/** Footnotes by the numbers printed with them; counted instead when a text runs over two pages and both begin with 1. */
function numbered(unit: StudyUnit): Numbered[] {
  const words = wordsOf(unit), labels = unit.footnotes.map((n) => n.label), own = labels.every(Boolean) && new Set(labels).size === labels.length;
  return unit.footnotes.map((n, i) => {
    const word = n.word != null && n.word < words.length ? n.word : null; // books saved by an older app do not have it
    return { no: own ? labels[i]! : String(i + 1), word, on: word === null ? "" : bare(words[word]!) };
  });
}

/** Right under the text they belong to, inside a line at its side. Each names the word it explains; more than three wait behind one row. */
function Footnotes({ notes, unit: { footnotes, lang }, unit, open, onToggle, scale, onReveal }: { notes: Numbered[]; unit: StudyUnit; open: readonly number[]; onToggle: (i: number) => void; scale: number; onReveal?: (y: number, height: number) => void }) {
  const color = useColor(), rtl = lang !== "en", many = footnotes.length > 3;
  const [all, setAll] = useRecyclingState(false, [unit]);
  const side = rtl ? { borderRightWidth: 2, paddingRight: 12 } as const : { borderLeftWidth: 2, paddingLeft: 12 } as const;
  const row = { flexDirection: rtl ? "row-reverse" : "row", alignItems: "center", gap: 8, minHeight: 44 } as const;
  return (
    <View style={{ marginTop: 12, borderColor: color.line, ...side }}>
      {many && <Pressable accessibilityRole="button" accessibilityState={{ expanded: all }} onPress={() => setAll(!all)} style={row}>
        <T as="smallStrong" tone={color.soft}>{`${footnotes.length} footnotes`}</T><View style={{ flex: 1 }} /><Icon name={all ? "up" : "down"} size={16} />
      </Pressable>}
      {footnotes.map((n, i) => {
        const { no, on } = notes[i]!, shown = open.includes(i);
        if (many && !all && !shown) return null;
        return (
          <View key={i}>
            <Pressable testID="footnote" accessibilityRole="button" accessibilityLabel={on ? `Footnote ${no}, on ${on}` : `Footnote ${no}`} accessibilityState={{ expanded: shown }} onPress={() => onToggle(i)} style={row}>
              <Badge no={no} open={shown} />
              {!!on && <Text style={[script(lang, lang === "ur" ? 14 : lang === "ar" ? 18 : 15), { color: shown ? color.accent : color.ink }]}>{on}</Text>}
              <T as="small" tone={color.soft}>Footnote</T><View style={{ flex: 1 }} /><Icon name={shown ? "up" : "down"} size={16} />
            </Pressable>
            {shown && <Opened {...(onReveal && { onReveal })}><Text style={[script(n.lang, Math.round((n.lang === "ur" ? 14 : 17) * scale)), { color: color.soft, paddingBottom: 12 }]}>{n.text}</Text></Opened>}
          </View>
        );
      })}
    </View>
  );
}
/** Says once where it stands, as soon as it is there. */
export function Opened({ children, onReveal }: { children: ReactNode; onReveal?: (y: number, height: number) => void }) {
  const view = useRef<ComponentRef<typeof View>>(null), [told, setTold] = useState(false);
  return <View ref={view} collapsable={false} onLayout={() => { if (told) return; setTold(true); view.current?.measureInWindow((_x, y, _w, h) => onReveal?.(y, h)); }}>{children}</View>;
}
