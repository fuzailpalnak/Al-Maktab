import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import type { StudyBook } from "@almaktab/contracts";
import { useStore, useStored } from "../../src/data/use.tsx";
import { Study } from "../../src/reader/study.tsx";
import { Write } from "../../src/reader/write.tsx";
import { shownRows, type Note, type Teacher } from "../../src/study/model.ts";
import { CoverOpens } from "../../src/ui/cover-opens.tsx";
import { Loading } from "../../src/ui/loading.tsx";
import { LightBar, Screen } from "../../src/ui/screen.tsx";
import { color as day, nightPage, PAGE, Palette, type Page } from "../../src/ui/theme.ts";

/** One book, opened for one of two things: to take notes in a lesson, or with `study` to go through the notes there are. */
export default function Reader() {
  const params = useLocalSearchParams<{ id: string; study?: string; notebook?: string; at?: string; only?: string; cover?: string }>();
  const id = Number(params.id), store = useStore();
  const book = useStored((s) => s.book(id), [id]);
  const start = useStored((s) => s.recall<string>(`place:${id}`), [id]);
  const page = useStored(async (s) => ({ ...PAGE, ...(await s.recall<Partial<Page>>("translations")), ...(await s.recall<Partial<Page>>("page")) }), []);
  const mine = useStored(async (s) => ({ notes: await s.notesForBook(id), teachers: await s.teachers(id) }), [id]);
  return (
    <Palette value={page?.night ? nightPage : day}>
      {page?.night && <LightBar />}
      {book && start !== undefined && page && mine
        ? <Pages key={id} book={book} {...mine} study={!!params.study} notebook={params.notebook ?? null} start={params.at ?? (params.study ? null : start)} only={params.only ?? null} page={page} onPage={(p) => { void store.remember("page", p).then(() => store.changed()); }} />
        : <Screen><Loading>Opening the book…</Loading></Screen>}
      {!!params.cover && <CoverOpens id={id} />}
    </Palette>
  );
}

interface Props { book: StudyBook; notes: Note[]; teachers: Teacher[]; study: boolean; notebook: string | null; start: string | null; /** Study only what this teacher taught */ only: string | null; page: Page; onPage: (page: Page) => void }
function Pages({ book, notes, teachers, study, notebook, only, ...shared }: Props) {
  const [rows] = useState(() => shownRows(book, new Set(notes.map((n) => n.target)))); // stay as they are while notes are taken
  return study ? <Study book={book} rows={rows} notes={notes} only={only} {...shared} /> : <Write book={book} rows={rows} teachers={teachers} notebook={notebook} {...shared} />;
}
