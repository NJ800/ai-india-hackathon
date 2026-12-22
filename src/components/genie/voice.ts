/**
 * Voice helpers for Genie (Web Speech API). Pure functions here; the React
 * hook lives in use-voice.ts. Nothing in voice can place an order on its own:
 * a transcript is text in the input box, and it goes through the same
 * confirmation matcher and code gate as typed text.
 */
// The same matcher the server-side gate uses (pure, no server imports).
import { isAffirmative } from "@/agent/affirm";
import { replyLanguage } from "@/agent/language";
import { parsePaymentChoice } from "@/agent/payment-choice";

export type VoiceLang = "en-IN" | "hi-IN";

export const VOICE_LANGS: { value: VoiceLang; label: string }[] = [
  { value: "en-IN", label: "English" },
  { value: "hi-IN", label: "हिंदी / Hinglish" },
];

/** Recognition language for the chat so far: hi-IN once the user writes Hinglish or Hindi. */
export function suggestedVoiceLang(userTexts: readonly string[]): VoiceLang {
  return userTexts.length && replyLanguage(userTexts) !== "english" ? "hi-IN" : "en-IN";
}

/** How long a voice error stays on screen (it also clears on the next keystroke). */
export const VOICE_ERROR_MS = 6000;

/** Recognition error codes (SpeechRecognitionErrorEvent.error) → what to tell the user. */
export function voiceErrorMessage(code: string): string | null {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow it in your browser's site settings, or type instead.";
    case "no-speech":
      return "I didn't hear anything. Tap the mic and try again.";
    case "audio-capture":
      return "No microphone found. Check that one is connected, or type instead.";
    case "network":
      // Chrome's recognition runs on a remote service; "network" usually means that
      // service is unreachable, not that the user is offline.
      return "Voice input isn't available right now. You can type instead.";
    case "language-not-supported":
      return "This browser can't recognise that language. Try English, or type instead.";
    case "aborted":
      return null; // the user stopped it
    default:
      return "Voice input stopped unexpectedly. Try again, or type instead.";
  }
}

/**
 * Auto-send (off by default) never sends a spoken "yes" while the latest order
 * summary needs an explicit acknowledgement (over budget / over ₹2,000):
 * that confirmation needs an on-screen tap on Send.
 */
export function shouldAutoSend(
  transcript: string,
  { autoSend, pendingAcknowledgement }: { autoSend: boolean; pendingAcknowledgement: boolean },
): boolean {
  if (!autoSend || !transcript.trim()) return false;
  // Hold anything the gate could read as a yes, including "cash on delivery".
  if (
    pendingAcknowledgement &&
    (isAffirmative(transcript) || parsePaymentChoice(transcript) === "COD")
  ) {
    return false;
  }
  return true;
}

/** Pick a voice for reading replies: exact language, then same language family, then default. */
export function pickVoice<V extends { lang: string; default?: boolean }>(
  voices: readonly V[],
  lang: VoiceLang,
): V | null {
  const norm = (l: string) => l.replace("_", "-").toLowerCase();
  return (
    voices.find((v) => norm(v.lang) === lang.toLowerCase()) ??
    voices.find((v) => norm(v.lang).startsWith(lang.slice(0, 2))) ??
    voices.find((v) => norm(v.lang).endsWith("-in")) ??
    voices.find((v) => v.default) ??
    null
  );
}

/** Text to read aloud: the reply only (never the trace), without Markdown symbols. */
export function speakableText(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/^\s*[*•-]\s+/gm, "")
    .replace(/₹\s?(\d)/g, "₹$1")
    .replace(/\s+/g, " ")
    .trim();
}
