import { useEffect, useLayoutEffect, useState } from "react";
import { Route, Routes, useLocation, useNavigationType, useParams } from "react-router";
import { NotFound, Spinner } from "./components/messages.tsx";
import { Wordmark } from "./components/frame.tsx";
import { settings, themeOf } from "./lib/settings.ts";
import { BookScreen } from "./screens/book.tsx";
import { BooksScreen } from "./screens/books.tsx";
import { HomeScreen } from "./screens/home.tsx";
import { PageScreen, ReaderScreen } from "./screens/reader.tsx";
import { ResultsScreen } from "./screens/results.tsx";

export function App() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  const theme = themeOf(settings.use().theme);
  // the themes are for reading; everything else is on paper. public/theme.js does the same before the first paint
  useLayoutEffect(() => {
    if (theme !== "paper" && /^\/books\/\d+\/./.test(pathname)) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
  }, [pathname, theme]);
  // a new screen opens at its top; going back returns to where it was
  useLayoutEffect(() => { if (type !== "POP") window.scrollTo(0, 0); }, [pathname, type]);
  return (
    <>
      <Splash />
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/search" element={<ResultsScreen />} />
        <Route path="/books" element={<BooksScreen />} />
        <Route path="/books/:id" element={<WithBook of={(id) => <BookScreen id={id} />} />} />
        <Route path="/books/:id/topics/:topic/:part?" element={<Reader />} />
        <Route path="/books/:id/:page" element={<Page />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}

const whole = (value: string | undefined) => (/^[1-9]\d{0,8}$/.test(value ?? "") ? Number(value) : null);

function WithBook({ of }: { of: (id: number) => React.ReactNode }) {
  const id = whole(useParams().id);
  return id ? of(id) : <NotFound />;
}

function Reader() {
  const { topic, part } = useParams();
  const section = topic === "0" ? 0 : whole(topic); // 0: what stands before the first topic
  const number = part === undefined ? 1 : whole(part);
  return section !== null && number ? <WithBook of={(id) => <ReaderScreen key={`${id}/${section}`} id={id} section={section} part={number} />} /> : <NotFound />;
}

function Page() {
  const page = whole(useParams().page);
  return page ? <WithBook of={(id) => <PageScreen id={id} page={page} />} /> : <NotFound />;
}

/** Only in the installed app, where the system would otherwise show an empty window while the fonts load. */
function Splash() {
  const [shown, setShown] = useState(() => matchMedia("(display-mode: standalone)").matches);
  useEffect(() => {
    if (!shown) return;
    let on = true;
    const drawn = new Promise((done) => setTimeout(done, 1100));
    void Promise.all([document.fonts.ready, drawn]).then(() => { if (on) setShown(false); });
    return () => { on = false; };
  }, [shown]);
  if (!shown) return null;
  return <div className="splash" aria-hidden="true"><Wordmark /><Spinner /></div>;
}
