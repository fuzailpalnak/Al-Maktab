import type { ReactNode } from "react";
import { Link } from "react-router";
import { RequestFailed } from "../api.ts";
import { Sheet } from "./frame.tsx";

export const Message = ({ children }: { children: ReactNode }) => (
  <div className="row"><div className="main"><div className="note-line" role="status">{children}</div></div></div>
);

/** Turns while something is on its way. Always beside words that say what, or in a place that shows it. */
export const Spinner = () => <span className="spinner" aria-hidden="true" />;

/** `children` says what is being waited for. It comes in after a moment, so a quick answer does not flicker. */
export const Loading = ({ children }: { children: ReactNode }) => <Message><p className="loading"><Spinner />{children}</p></Message>;

export const Failed = ({ what, retry }: { what: string; retry: () => void }) => (
  <Message><p>{what} did not load. Check your connection.</p><button className="link" onClick={retry}>Try again</button></Message>
);

export const NotFound = ({ what = "This page" }: { what?: string }) => (
  <Sheet name="missing" title="Not found">
    <Message><p>{what} does not exist.</p><Link className="link" to="/books">See all books &amp; notes</Link></Message>
  </Sheet>
);

export const isMissing = (error: Error | null) => error instanceof RequestFailed && error.status === 404;
