import { describe, expect, it } from "vitest";
import {
  pickVoice,
  shouldAutoSend,
  speakableText,
  suggestedVoiceLang,
  voiceErrorMessage,
} from "./voice";

describe("shouldAutoSend", () => {
  it("never sends when auto-send is off (the default)", () => {
    expect(shouldAutoSend("haan", { autoSend: false, pendingAcknowledgement: false })).toBe(false);
  });
  it("sends ordinary requests when auto-send is on", () => {
    expect(shouldAutoSend("paneer dikhao", { autoSend: true, pendingAcknowledgement: false })).toBe(
      true,
    );
    expect(shouldAutoSend("yes", { autoSend: true, pendingAcknowledgement: false })).toBe(true);
  });
  it("holds a spoken yes for an on-screen tap when the summary needs an acknowledgement", () => {
    for (const yes of ["yes", "haan ji", "theek hai, kar do", "bilkul"]) {
      expect(shouldAutoSend(yes, { autoSend: true, pendingAcknowledgement: true })).toBe(false);
    }
    // Not a yes: fine to send.
    expect(shouldAutoSend("nahi, ruko", { autoSend: true, pendingAcknowledgement: true })).toBe(
      true,
    );
  });
  it("ignores empty transcripts", () => {
    expect(shouldAutoSend("  ", { autoSend: true, pendingAcknowledgement: false })).toBe(false);
  });
});

describe("voiceErrorMessage", () => {
  it("explains denied permission, silence and network errors", () => {
    expect(voiceErrorMessage("not-allowed")).toMatch(/blocked/);
    expect(voiceErrorMessage("no-speech")).toMatch(/didn't hear/);
    expect(voiceErrorMessage("network")).toBe(
      "Voice input isn't available right now. You can type instead.",
    );
    expect(voiceErrorMessage("aborted")).toBeNull();
    expect(voiceErrorMessage("something-new")).toMatch(/stopped/);
  });
});

describe("pickVoice", () => {
  const voices = [
    { lang: "en-US", default: true, name: "US" },
    { lang: "en-GB", name: "GB" },
    { lang: "hi_IN", name: "Hindi" },
    { lang: "en-IN", name: "India" },
  ];
  it("prefers the exact language, then the family, then any Indian voice, then default", () => {
    expect(pickVoice(voices, "en-IN")!.name).toBe("India");
    expect(pickVoice(voices, "hi-IN")!.name).toBe("Hindi");
    expect(pickVoice([voices[0]!, voices[1]!], "hi-IN")!.name).toBe("US");
    expect(pickVoice([], "en-IN")).toBeNull();
  });
});

describe("speakableText", () => {
  it("drops Markdown symbols", () => {
    expect(speakableText("* **Pani Puri** – ₹92\n*(note)*")).toBe("Pani Puri – ₹92 (note)");
  });
});

describe("suggestedVoiceLang", () => {
  it("hi-IN after Hinglish or Hindi, else en-IN", () => {
    expect(suggestedVoiceLang([])).toBe("en-IN");
    expect(suggestedVoiceLang(["paneer under 250 please"])).toBe("en-IN");
    expect(suggestedVoiceLang(["kuch teekha khana hai"])).toBe("hi-IN");
    expect(suggestedVoiceLang(["kuch teekha khana hai", "5"])).toBe("hi-IN");
    expect(suggestedVoiceLang(["मुझे पनीर चाहिए"])).toBe("hi-IN");
  });
});

describe("shouldAutoSend holds anything the gate reads as a yes while a warning is pending", () => {
  it.each(["cash on delivery", "cod karna", "haan cod", "yes cash on delivery", "haan"])(
    "%s",
    (t) => {
      expect(shouldAutoSend(t, { autoSend: true, pendingAcknowledgement: true })).toBe(false);
      expect(shouldAutoSend(t, { autoSend: true, pendingAcknowledgement: false })).toBe(true);
    },
  );
});
