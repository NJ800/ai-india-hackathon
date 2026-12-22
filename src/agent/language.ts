/**
 * Which language to reply in, decided in code (not left for the model to notice).
 * Devanagari → Hindi. Latin text with Hindi/Hinglish words → Hinglish. Otherwise
 * English. A message with no signal ("5", "ok", "COD") keeps the language of the
 * user's previous messages.
 */
import { languagePack } from "./language-pack";

export type ReplyLanguage = "english" | "hinglish" | "hindi";

/** Pack markers that are also everyday English words: not a Hinglish signal on their own. */
const ENGLISH_HOMOGRAPHS = new Set(["do", "me", "to", "the", "a", "i"]);

/**
 * Words that, in Latin script, are clearly Hindi/Hinglish (not also common English):
 * this list plus the language pack's markers (one source of words).
 */
const HINGLISH = new Set(
  `hai hain haan haa nahi nahin nai kya kyun kaise kaun kaunsa kaunsi kab kahan karo karna karoon karun
  karunga kar karke kardo dena dijiye dedo chahiye chaiye khana khaana khaoge khayenge kuch kuchh
  teekha tikha meetha mitha halka wala wali wale bhai yaar mein mujhe hum humein tum aap aapka mera
  meri hamara aur bhi abhi wahi wohi woh wo ye yeh isko usko iska uska thoda zyada bahut sasta jaldi
  bhook lagi lagta lag rahi achha accha acha theek thik bilkul bolo batao dikhao dikha chalega chalo
  matlab pehla pehli doosra dusra teesra chautha paanchwa aakhri ek aur ruko mat nakad paise rupaye
  waala pichli pichla baar wapas sabse liye ke liye raha rahe rahi diya diye gaya gaye hoga hogi`
    .split(/\s+/)
    .filter(Boolean)
    .concat(languagePack.reply_language_markers.hinglish)
    .filter((w) => !ENGLISH_HOMOGRAPHS.has(w)),
);
const DEVANAGARI = /[\u0900-\u097F]/;

/** The language of one message, or null if it gives no signal. */
export function messageLanguage(text: string): ReplyLanguage | null {
  if (DEVANAGARI.test(text)) return "hindi";
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.some((w) => HINGLISH.has(w))) return "hinglish";
  // Two or more plain English words with no Hinglish marker → English.
  return words.filter((w) => w.length > 1).length >= 2 ? "english" : null;
}

/** Reply in the language of the latest user message that has a signal; default English. */
export function replyLanguage(userTexts: readonly string[]): ReplyLanguage {
  for (let i = userTexts.length - 1; i >= 0; i--) {
    const l = messageLanguage(userTexts[i]!);
    if (l) return l;
  }
  return "english";
}
