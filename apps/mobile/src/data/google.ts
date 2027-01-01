import type { SignIn } from "@almaktab/contracts";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import { NOTES, request } from "./api.ts";

const KEPT = "almaktab.verifier", web = Platform.OS === "web";
/** In a browser: that this page was opened by coming back from Google. Read at once, before the router goes elsewhere. */
let returned = web && window.location.pathname === "/account" ? { url: window.location.href, verifier: window.sessionStorage.getItem(KEPT) } : null;

function proofIn(url: string, verifier: string): SignIn | null {
  const { ticket, problem } = Linking.parse(url).queryParams ?? {};
  if (problem) throw new Error(String(problem));
  return ticket ? { ticket: String(ticket), verifier } : null; // neither: they closed Google's page
}

/**
 * Opens Google's page to choose an account, in the phone's own browser. null when it was closed again.
 * The server speaks with Google (apps/notes-api/src/google.ts), so this works in Expo Go too and the app holds no keys.
 */
export async function askGoogle(): Promise<SignIn | null> {
  const verifier = `${Crypto.randomUUID()}${Crypto.randomUUID()}`;
  const challenge = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);
  await request(`${NOTES}/health/live`); // without internet it is said here, not by an empty browser page
  // An iPhone's sign-in window hands this address to whoever opened it, so it works in Expo Go too, also in a published app, whose own address
  // the notes server does not know. Android needs the address that really opens the app.
  const back = web ? `${window.location.origin}/account` : Platform.OS === "ios" ? "almaktab://account" : Linking.createURL("account");
  const start = `${NOTES}/v1/google/start?${new URLSearchParams({ challenge, back })}`;
  if (web) { // the whole page goes there: the headers our database needs in a browser cut it off from a second window
    window.sessionStorage.setItem(KEPT, verifier);
    window.location.assign(start);
    return new Promise(() => undefined);
  }
  const result = await WebBrowser.openAuthSessionAsync(start, back);
  return result.type === "success" ? proofIn(result.url, verifier) : null;
}

/** In a browser: what Google sent this page back with, once. */
export function backFromGoogle(): SignIn | null {
  const mine = returned;
  returned = null;
  if (!mine?.verifier) return null;
  window.sessionStorage.removeItem(KEPT);
  return proofIn(mine.url, mine.verifier);
}
