import { useEffect, useState } from "react";
import type { SignIn } from "@almaktab/contracts";
import { useSync } from "./backup.tsx";
import { askGoogle, backFromGoogle } from "./google.ts";

/** Signing in from a screen: `press` opens Google, `done` is called once this phone is signed in and its notes are here. */
export function useSignIn(done?: () => void) {
  const { sync, opened } = useSync(), [working, setWorking] = useState(false), [problem, setProblem] = useState("");
  const go = async (ask: () => Promise<SignIn | null> | SignIn | null) => {
    setWorking(true); setProblem("");
    try {
      const proof = await ask();
      if (proof) { await sync.signIn(proof); done?.(); }
    } catch (e) { setProblem((e as Error).message); }
    setWorking(false);
  };
  useEffect(() => { if (opened) void go(backFromGoogle); }, [opened]);
  return { working, problem, press: () => void go(askGoogle) };
}
