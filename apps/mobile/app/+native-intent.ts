/** Android hands the way back from Google to the router as well. The screen that asked is still open and gets the answer itself: go nowhere. */
export const redirectSystemPath = ({ path, initial }: { path: string; initial: boolean }) => (!/[/:]account\?(ticket|problem)=/.test(path) ? path : initial ? "/" : "");
