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
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noop = () => () => {};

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
  const rec = useRef<Recognition | null>(null);
  const finalText = useRef("");
  const onFinalRef = useRef(onFinal);
  useEffect(() => {
    onFinalRef.current = onFinal;
  }, [onFinal]);

  const stop = useCallback(() => rec.current?.stop(), []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setError("Voice input isn't supported in this browser. Try Chrome or Edge, or type instead.");
      return;
    }
    rec.current?.abort();
    const r = new Ctor();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    finalText.current = "";
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) finalText.current += res[0].transcript;
        else live += res[0].transcript;
      }
      setInterim(live);
    };
    r.onerror = (e) => setError(voiceErrorMessage(e.error));
    r.onend = () => {
      setListening(false);
      setInterim("");
      rec.current = null;
      const text = finalText.current.trim();
      if (text) onFinalRef.current(text);
    };
    rec.current = r;
    setError(null);
    setInterim("");
    setListening(true);
    try {
      r.start();
    } catch {
      setListening(false);
      setError(voiceErrorMessage("unknown"));
    }
  }, [lang]);

  // A voice error is a passing note, not a blocker: it clears itself.
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), VOICE_ERROR_MS);
    return () => clearTimeout(t);
  }, [error]);

  const clearError = useCallback(() => setError(null), []);

  // Stop listening if the component goes away.
  useEffect(() => () => rec.current?.abort(), []);

  return { listening, interim, error, start, stop, clearError };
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
