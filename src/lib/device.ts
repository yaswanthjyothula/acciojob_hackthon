import { api } from "./api.ts";
import { createStore } from "./store.ts";

/** Browser features that may or may not exist: installing, notifications and speech. */

/** Chrome's offer to install the app. Other browsers never send one. */
export const installPrompt = createStore<{ prompt(): Promise<unknown> } | null>(null);
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt.set(e as Event & { prompt(): Promise<unknown> });
});
addEventListener("appinstalled", () => installPrompt.set(null));

export function startServiceWorker() {
  if (import.meta.env.PROD && "serviceWorker" in navigator)
    addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

const toBytes = (key: string) =>
  Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Asks for permission, then registers this browser for wickets in the match being played now. */
export async function turnOnAlerts(matchId: string): Promise<string | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return /iPhone|iPad/.test(navigator.userAgent)
      ? "On an iPhone, add Krikbuzz to your Home Screen first, then turn on alerts from there."
      : "This browser doesn't support wicket alerts.";
  }
  if ((await Notification.requestPermission()) !== "granted")
    return "Alerts are blocked. Allow notifications for this site in your browser settings.";
  const worker = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 5000)),
  ]);
  if (!worker) return "Alerts aren't ready yet. Reload the page and try again.";
  const { key } = await api<{ key: string }>("GET", "/push/key");
  const old = await worker.pushManager.getSubscription();
  const subscription =
    old ?? (await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) }));
  await api("POST", `/matches/${matchId}/push`, { subscription });
  return null;
}

export async function turnOffAlerts(matchId: string) {
  const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  await api("DELETE", `/matches/${matchId}/push`, { endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/** The part of the browser's speech recognition that is used here. Safari and Chrome still give it a name of their own. */
interface Recognizer {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult(e: { results: Iterable<{ transcript: string }[]> }): void;
  onerror(e: { error: string }): void;
  onend(): void;
  start(): void;
  stop(): void;
}

type Recognizers = Partial<Record<"SpeechRecognition" | "webkitSpeechRecognition", new () => Recognizer>>;
const { SpeechRecognition, webkitSpeechRecognition } = window as Recognizers;
const Recognition = SpeechRecognition ?? webkitSpeechRecognition;
export const canListen = !!Recognition;

const HEARING: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in your browser settings, or type your question.",
  "no-speech": "I didn't hear anything. Tap the microphone and try again.",
  network: "Speech needs an internet connection. Type your question instead.",
};

/** Listens for one question. Returns a function that stops listening. */
export function listen(on: { words(text: string): void; done(text: string): void; error(message: string): void }) {
  const r = new Recognition!();
  r.lang = "en-IN";
  r.interimResults = true;
  r.maxAlternatives = 1;
  let text = "";
  let failed = false;
  r.onresult = (e) => {
    text = [...e.results].map(([best]) => best!.transcript).join("");
    on.words(text);
  };
  r.onerror = (e) => {
    failed = true;
    on.error(
      e.error === "aborted" ? "" : (HEARING[e.error] ?? "I couldn't hear that. Try again, or type your question."),
    );
  };
  r.onend = () => {
    if (failed) return;
    if (text.trim()) on.done(text.trim());
    else on.error(HEARING["no-speech"]!);
  };
  r.start();
  return () => r.stop();
}

export const canSpeak = "speechSynthesis" in window;
export const hush = () => {
  if (canSpeak) speechSynthesis.cancel();
};

export function speak(text: string, done?: () => void) {
  if (!canSpeak) return;
  hush();
  // "142/3" is read as "142 for 3", the way a commentator says it.
  const u = new SpeechSynthesisUtterance(
    text.replace(/(\d+)\/(\d+)/g, "$1 for $2").replace(/\b(km\/h|kph)\b/g, "kilometres an hour"),
  );
  u.lang = "en-IN";
  u.voice = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-") === "en-IN") ?? null;
  if (done) u.onend = done;
  speechSynthesis.speak(u);
}

let next = "";
/** Reads a match out, line after line. A wicket or a six cuts in. Anything else waits its turn, and only the newest waits. */
export function commentate(line: string, cutIn: boolean) {
  if (canSpeak && speechSynthesis.speaking && !cutIn) return void (next = line);
  next = "";
  speak(line, () => next && commentate(next, false));
}
