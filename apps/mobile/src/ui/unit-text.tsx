import { memo, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import type { StudyUnit } from "@almaktab/contracts";
import { wordsOfLine, type Range } from "../study/model.ts";
import { T } from "./parts.tsx";
import { color, script } from "./theme.ts";

interface Box { x: number; y: number; w: number; h: number }
/** How the words look: tinted where there are notes while studying, underlined while writing. */
export interface Look { noted: boolean[]; whole: boolean; lit: Range | null; studying: boolean }

interface Props {
  unit: StudyUnit;
  look: Look;
  onTap: (word: number) => void;
  /** A finger slides over words; `done` when it is lifted. Not given while studying. */
  onSlide?: (range: Range, done: boolean) => void;
  shown: { ur: boolean; en: boolean };
}

/**
 * A text whose words can be tapped and slid over. A sideways slide selects and an up or down one scrolls,
 * so the two never fight. Each word is a view of its own: that is how the finger finds it.
 */
export const UnitText = memo(function UnitText({ unit, look, onTap, onSlide, shown }: Props) {
  const lines = useMemo(() => {
    let at = 0;
    return unit.lines.map((l) => ({ quiet: l.quiet, words: wordsOfLine(l.text).map((text) => ({ text, at: at++ })) }));
  }, [unit]);
  const lineBoxes = useRef<Record<number, Box>>({}), wordBoxes = useRef<Record<number, Box & { line: number }>>({});
  const wordAt = (x: number, y: number): number | null => {
    let best: number | null = null, distance = 28; // a finger between two words means the nearer one
    for (const key in wordBoxes.current) {
      const b = wordBoxes.current[key]!, line = lineBoxes.current[b.line];
      if (!line) continue;
      const left = line.x + b.x, top = line.y + b.y;
      const dx = Math.max(left - x, 0, x - left - b.w), dy = Math.max(top - y, 0, y - top - b.h);
      const d = dx + dy * 2;
      if (d < distance) { best = Number(key); distance = d; }
    }
    return best;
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
  const tap = useTapGesture({ runOnJS: true, maxDistance: 10, onActivate: (e) => { const word = wordAt(e.x, e.y); if (word !== null) onTap(word); } });
  const gesture = useExclusiveGestures(pan, tap);

  const isLit = (at: number) => !!look.lit && at >= look.lit.from && at <= look.lit.to;
  const fillOf = (at: number) => (isLit(at) || (look.studying && look.noted[at]) ? color.marked : look.studying && look.whole ? color.markedWhole : "transparent");
  const rtl = unit.lang !== "en", size = unit.lang === "ar" ? 25 : unit.lang === "ur" ? 18 : 17;
  return (
    <View style={{ gap: 4 }}>
      <GestureDetector gesture={gesture} touchAction="pan-y" userSelect="none">
        <View collapsable={false} accessible accessibilityLabel={unit.lines.map((l) => l.text).join(" ")} testID="unit">
          {lines.map((line, i) => (
            <View key={i} style={{ flexDirection: rtl ? "row-reverse" : "row", flexWrap: "wrap" }}
              onLayout={({ nativeEvent: { layout: l } }) => { lineBoxes.current[i] = { x: l.x, y: l.y, w: l.width, h: l.height }; }}>
              {line.words.map(({ text, at }, nth) => {
                const lit = isLit(at), noted = look.noted[at], fill = fillOf(at);
                // a highlight is round where it begins and where it ends
                const starts = nth === 0 || fillOf(at - 1) !== fill ? 8 : 0, ends = nth === line.words.length - 1 || fillOf(at + 1) !== fill ? 8 : 0, [left, right] = rtl ? [ends, starts] : [starts, ends];
                return (
                  <View key={at} style={{ backgroundColor: fill, paddingHorizontal: rtl ? 3.5 : 2.5, borderTopLeftRadius: left, borderBottomLeftRadius: left, borderTopRightRadius: right, borderBottomRightRadius: right }}
                    onLayout={({ nativeEvent: { layout: l } }) => { wordBoxes.current[at] = { x: l.x, y: l.y, w: l.width, h: l.height, line: i }; }}>
                    <Text style={[script(unit.lang, line.quiet && unit.lang === "ar" ? 20 : size), { color: lit ? color.accent : line.quiet ? color.soft : color.ink }]}>{text}</Text>
                    {!look.studying && noted && <View style={{ position: "absolute", left: 2, right: 2, bottom: unit.lang === "ar" ? 3 : 1, height: 2, backgroundColor: color.accent }} />}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </GestureDetector>
      {!!unit.reference && <Text style={[script(rtl ? (unit.lang === "ur" ? "ur" : "ar") : "en", rtl ? (unit.lang === "ur" ? 13 : 15) : 13), { color: color.soft }]}>{unit.reference}</Text>}
      {unit.translations.filter((t) => (t.lang === "ur" ? shown.ur : shown.en)).map((t) => (
        <Text key={t.lang} style={[script(t.lang, t.lang === "ur" ? 16 : 15), { color: color.soft, paddingTop: 8 }]}>{t.text}</Text>
      ))}
      <Footnotes unit={unit} />
    </View>
  );
});

function Footnotes({ unit: { footnotes } }: { unit: StudyUnit }) {
  const [open, setOpen] = useState(false);
  if (!footnotes.length) return null;
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
        <T as="small" tone={color.soft}>{open ? "Hide footnotes" : footnotes.length === 1 ? "1 footnote" : `${footnotes.length} footnotes`}</T>
      </Pressable>
      {open && footnotes.map((n, i) => <Text key={i} style={[script(n.lang, n.lang === "ur" ? 14 : 16), { color: color.soft, paddingBottom: 8 }]}>{n.label ? `${n.label}. ` : ""}{n.text}</Text>)}
    </View>
  );
}
