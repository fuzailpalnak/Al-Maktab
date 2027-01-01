import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import type { StudyBook } from "@almaktab/contracts";
import { useStore, useStored } from "../../src/data/use.tsx";
import { Study } from "../../src/reader/study.tsx";
import { ByPart, wholeOf } from "../../src/reader/by-part.tsx";
import { Write } from "../../src/reader/write.tsx";
import { shownRows, type Note, type Teacher } from "../../src/study/model.ts";
import { isShamela, WHOLE } from "../../src/study/shamela.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { Settle } from "../../src/ui/parts.tsx";
import { LightBar, Screen } from "../../src/ui/screen.tsx";
import { color as day, nightPage, PAGE, Palette, type Page } from "../../src/ui/theme.ts";

/** One book, opened for one of two things: to take notes in a lesson, or with `study` to go through the notes there are. */
export default function Reader() {
  const params = useLocalSearchParams<{ id: string; study?: string; notebook?: string; at?: string; only?: string }>();
  const id = Number(params.id), store = useStore();
  // of a long book of Shamela only what is studied is opened, and in a lesson one part after the other
  const long = useStored(async (s) => { const b = await s.shamela(id); return b && b.pageCount > WHOLE ? b : null; }, [id]);
  const book = useStored(async (s) => (long === undefined ? null : !long ? s.book(id) : params.study ? s.book(id, (await s.notesForBook(id)).map((n) => n.target)) : null), [id, long, params.study]);
  const start = useStored((s) => s.recall<string>(`place:${id}`), [id]);
  const page = useStored(async (s) => ({ ...PAGE, ...(await s.recall<Partial<Page>>("translations")), ...(await s.recall<Partial<Page>>("page")) }), []);
  const mine = useStored(async (s) => ({ notes: await s.notesForBook(id), teachers: await s.teachers(id) }), [id]);
  return (
    <Palette value={page?.night ? nightPage : day}>
      {page?.night && <LightBar />}
      <View style={{ flex: 1, backgroundColor: page?.night ? nightPage.paper : day.paper }}>
        {long && !params.study && start !== undefined && page && mine
          ? <Settle><ByPart key={id} book={long} {...mine} notebook={params.notebook ?? null} start={params.at ?? start} page={page} onPage={(p) => { void store.remember("page", p).then(() => store.changed()); }} /></Settle>
          : book && start !== undefined && page && mine
          ? <Settle><Pages key={id} book={book} {...mine} study={!!params.study} notebook={params.notebook ?? null} start={params.at ?? (params.study ? null : start)} only={params.only ?? null} page={page} onPage={(p) => { void store.remember("page", p).then(() => store.changed()); }} /></Settle>
          : <Screen><Loading>Opening the book…</Loading></Screen>}
      </View>
    </Palette>
  );
}

interface Props { book: StudyBook; notes: Note[]; teachers: Teacher[]; study: boolean; notebook: string | null; start: string | null; /** Study only what this teacher taught */ only: string | null; page: Page; onPage: (page: Page) => void }
function Pages({ book, notes, teachers, study, notebook, only, ...shared }: Props) {
  const [more] = useState(() => (isShamela(book.id) ? wholeOf(book.id) : undefined));
  const [rows] = useState(() => shownRows(book, new Set(notes.map((n) => n.target)))); // stay as they are while notes are taken
  return study ? <Study book={book} rows={rows} notes={notes} only={only} {...shared} /> : <Write book={book} rows={rows} teachers={teachers} notebook={notebook} more={more} {...shared} />;
}
