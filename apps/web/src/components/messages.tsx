import type { ReactNode } from "react";
import { Link } from "react-router";
import { RequestFailed } from "../api.ts";
import { Sheet } from "./frame.tsx";

export const Message = ({ children }: { children: ReactNode }) => (
  <div className="row"><div className="main"><div className="note-line" role="status">{children}</div></div></div>
);

export const Failed = ({ what, retry }: { what: string; retry: () => void }) => (
  <Message><p>{what} did not load. Check your connection.</p><button className="under" onClick={retry}>Try again</button></Message>
);

export const NotFound = ({ what = "This page" }: { what?: string }) => (
  <Sheet name="missing" title="Not found">
    <Message><p>{what} does not exist.</p><Link className="tap under" to="/books">See all books</Link></Message>
  </Sheet>
);

export const isMissing = (error: Error | null) => error instanceof RequestFailed && error.status === 404;
