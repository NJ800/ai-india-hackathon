"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  pickVoice,
  speakableText,
  VOICE_ERROR_MS,
  voiceErrorMessage,
  type VoiceLang,
} from "./voice";

/** The parts of the Web Speech recognition API we use (not in TypeScript's DOM types). */
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  /** On-device recognition (Chrome 139+); unknown elsewhere, where setting it is harmless. */
  processLocally?: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}
type Availability = "available" | "downloadable" | "downloading" | "unavailable";
interface OnDeviceOptions {
  langs: string[];
  processLocally: true;
}
type RecognitionCtor = (new () => Recognition) & {
  available?: (o: OnDeviceOptions) => Promise<Availability>;
  install?: (o: OnDeviceOptions) => Promise<boolean>;
};

/** The user chose on-device recognition (kept per browser). */
const LOCAL_KEY = "twiggy:voice-on-device";
function localChosen(): boolean {
  try {
    return localStorage.getItem(LOCAL_KEY) === "1";
  } catch {
    return false;
  }
}
function setLocalChosen(on: boolean) {
  try {
    if (on) localStorage.setItem(LOCAL_KEY, "1");
    else localStorage.removeItem(LOCAL_KEY);
  } catch {
    // storage blocked: the choice lasts for this page only
  }
}

/** Can this browser recognise `lang` on the device (now or after a download)? */
async function onDevicePossible(Ctor: RecognitionCtor, lang: string): Promise<boolean> {
  if (!Ctor.available || !Ctor.install) return false;
  try {
    return (await Ctor.available({ langs: [lang], processLocally: true })) !== "unavailable";
  } catch {
    return false;
  }
}

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noop = () => () => {};

/** After Stop, how long the recogniser gets to finish before we cut it off. */
export const STOP_GRACE_MS = 1500;
/** One tap never listens longer than this. */
export const MAX_LISTEN_MS = 20_000;
/** Give up waiting for a language-pack download after this long. */
const INSTALL_TIMEOUT_MS = 180_000;

/** Feature detection that is false during SSR and correct after hydration. */
export function useVoiceSupport() {
  const recognition = useSyncExternalStore(
    noop,
    () => recognitionCtor() !== null,
    () => false,
  );
  const synthesis = useSyncExternalStore(
    noop,
    () => typeof window !== "undefined" && "speechSynthesis" in window,
    () => false,
  );
  return { recognition, synthesis };
}

/**
 * Mic input: live interim text while speaking, `onFinal(text)` when done.
 * One utterance per start; Esc or stop() ends it.
 *
 * Chrome normally sends audio to Google's speech service. When that service
 * can't be reached it reports "network". If the browser can recognise speech
 * on the device, we then offer `switchToOnDevice()`: one click installs the
 * language pack (a download needs that click) and listens again locally.
 */
export function useVoiceInput({
  lang,
  onFinal,
}: {
  lang: VoiceLang;
  onFinal: (text: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Offer the on-device fallback next to the error. */
  const [offerOnDevice, setOfferOnDevice] = useState(false);
  const [installing, setInstalling] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const finalText = useRef("");
  const onFinalRef = useRef(onFinal);
  useEffect(() => {
    onFinalRef.current = onFinal;
  }, [onFinal]);

  /** Words heard but not yet final: kept if the user stops early. */
  const liveText = useRef("");
  /** Ends the current session exactly once, whichever way it ends. */
  const finishRef = useRef<(() => void) | null>(null);

  // Stop asks the recogniser to finish. Some recognisers (notably on-device)
  // may not report the end promptly, so after a short grace period we abort
  // and finish ourselves: the mic must never stay on after Stop.
  const stop = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    try {
      r.stop();
    } catch {
      // already stopping
    }
    setTimeout(() => {
      if (rec.current !== r) return;
      try {
        r.abort();
      } catch {
        // ignore
      }
      finishRef.current?.();
    }, STOP_GRACE_MS);
  }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setError("Voice input isn't supported in this browser. Try Chrome or Edge, or type instead.");
      return;
    }
    if (rec.current) {
      try {
        rec.current.abort();
      } catch {
        // ignore
      }
      finishRef.current?.();
    }
    const r = new Ctor();
    const local = localChosen() && !!Ctor.install;
    if (local) r.processLocally = true;
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    finalText.current = "";
    liveText.current = "";
    let done = false;
    const cap = setTimeout(() => {
      if (rec.current === r) stop();
    }, MAX_LISTEN_MS);
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(cap);
      if (rec.current === r) rec.current = null;
      if (finishRef.current === finish) finishRef.current = null;
      setListening(false);
      setInterim("");
      const text = (finalText.current || liveText.current).trim();
      if (text) onFinalRef.current(text);
    };
    finishRef.current = finish;
    r.onresult = (e) => {
      let live = "";
      let gotFinal = false;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) {
          finalText.current += res[0].transcript;
          gotFinal = true;
        } else live += res[0].transcript;
      }
      liveText.current = live;
      setInterim(live);
      // One utterance per tap: once the words are final, end the session.
      if (gotFinal) stop();
    };
    r.onerror = (e) => {
      // On-device chosen but this language's pack isn't installed (e.g. after switching language).
      const packMissing =
        local && (e.error === "service-not-allowed" || e.error === "language-not-supported");
      const serviceDown = e.error === "network" && !local;
      if (packMissing) setLocalChosen(false);
      setError(
        packMissing
          ? "On-device voice isn't set up for this language yet."
          : voiceErrorMessage(e.error),
      );
      if (packMissing || serviceDown) {
        void onDevicePossible(Ctor, lang).then((ok) => {
          if (ok) {
            setOfferOnDevice(true);
            if (serviceDown) {
              setError(
                "Chrome can't reach its online speech service. You can switch to on-device voice (a one-time download), or type instead.",
              );
            }
          }
        });
      }
    };
    r.onend = finish;
    rec.current = r;
    setError(null);
    setOfferOnDevice(false);
    setInterim("");
    setListening(true);
    try {
      r.start();
    } catch {
      clearTimeout(cap);
      rec.current = null;
      finishRef.current = null;
      setListening(false);
      setError(voiceErrorMessage("unknown"));
    }
  }, [lang, stop]);

  // A voice error is a passing note, not a blocker: it clears itself, unless it
  // carries the on-device offer, which stays until used or dismissed.
  useEffect(() => {
    if (!error || offerOnDevice || installing) return;
    const t = setTimeout(() => setError(null), VOICE_ERROR_MS);
    return () => clearTimeout(t);
  }, [error, offerOnDevice, installing]);

  const clearError = useCallback(() => {
    setError(null);
    setOfferOnDevice(false);
  }, []);

  /** Must run inside the click handler: a download needs the user's gesture. */
  const switchToOnDevice = useCallback(async () => {
    const Ctor = recognitionCtor();
    if (!Ctor?.install) return;
    setInstalling(true);
    setOfferOnDevice(false);
    setError("Setting up on-device voice… this can take a minute the first time.");
    let ok = false;
    try {
      ok = await Promise.race([
        Ctor.install({ langs: [lang], processLocally: true }),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), INSTALL_TIMEOUT_MS)),
      ]);
    } catch {
      ok = false;
    }
    setInstalling(false);
    if (!ok) {
      setError("This browser couldn't set up on-device voice. You can type instead.");
      return;
    }
    setLocalChosen(true);
    start();
  }, [lang, start]);

  // Stop listening if the component goes away.
  useEffect(
    () => () => {
      try {
        rec.current?.abort();
      } catch {
        // ignore
      }
    },
    [],
  );

  return {
    listening,
    interim,
    error,
    offerOnDevice,
    installing,
    start,
    stop,
    clearError,
    switchToOnDevice,
  };
}

/** Read a reply aloud (cancels anything still being read). */
export function speak(text: string, lang: VoiceLang) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const say = speakableText(text);
  if (!say) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(say);
  u.lang = lang;
  const voice = pickVoice(window.speechSynthesis.getVoices(), lang);
  if (voice) u.voice = voice;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}
