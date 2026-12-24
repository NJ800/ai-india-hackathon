import { expect, test, type Page } from "@playwright/test";

/**
 * Voice in Genie (B2). The Web Speech APIs are mocked in the test browser only:
 * a fake SpeechRecognition "hears" window.__say, and a fake speechSynthesis
 * records what would be read aloud. Scripted model, like genie.spec.ts.
 */
test.skip(!!process.env.BASE_URL, "scripted-model flow runs only against the local test server");

declare global {
  interface Window {
    __say?: string;
    __sayError?: string;
    __sayHold?: boolean;
    __spoken: string[];
    /** On-device recognition: availability to report, and what install() was asked. */
    __onDevice?: "available" | "downloadable" | "unavailable";
    __installed?: string[];
    /** A recogniser that ignores stop()/abort() and never reports the end. */
    __stuck?: boolean;
  }
}

async function mockSpeech(page: Page, { supported = true } = {}) {
  await page.addInitScript((supported: boolean) => {
    window.__spoken = [];
    if (!supported) {
      // @ts-expect-error test-only removal
      delete window.SpeechRecognition;
      // @ts-expect-error test-only removal
      delete window.webkitSpeechRecognition;
      return;
    }
    class FakeRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      processLocally = false;
      static available() {
        return Promise.resolve(window.__onDevice ?? "unavailable");
      }
      static install(o: { langs: string[]; processLocally: boolean }) {
        window.__installed = o.processLocally ? o.langs : [];
        return Promise.resolve(window.__onDevice !== "unavailable" && o.processLocally);
      }
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      private ended = false;
      private end() {
        if (this.ended) return;
        this.ended = true;
        this.onend?.();
      }
      start() {
        if (window.__sayHold) {
          // Keeps listening until stop()/Esc; shows what it has heard so far.
          if (window.__say) {
            const t = window.__say;
            setTimeout(
              () =>
                this.onresult?.({
                  resultIndex: 0,
                  results: [{ isFinal: false, 0: { transcript: t } }],
                }),
              150,
            );
          }
          return;
        }
        setTimeout(() => {
          // The online service is the one that fails; on-device recognition still works.
          if (window.__sayError && !this.processLocally) {
            this.onerror?.({ error: window.__sayError });
            return this.end();
          }
          const t = window.__say ?? "";
          this.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: false, 0: { transcript: t.slice(0, 4) } }],
          });
          setTimeout(() => {
            this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: t } }] });
            this.end();
          }, 250);
        }, 150);
      }
      stop() {
        if (!window.__stuck) this.end();
      }
      abort() {
        if (!window.__stuck) this.end();
      }
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: FakeRecognition,
      configurable: true,
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        lang = "";
        voice: unknown = null;
        constructor(public text: string) {}
      },
      configurable: true,
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak: (u: { text: string }) => window.__spoken.push(u.text),
        cancel: () => {},
        getVoices: () => [{ lang: "en-IN", name: "Test India", default: true }],
      },
      configurable: true,
    });
  }, supported);
}

async function signUp(page: Page, budget: number) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`voice${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill(String(budget));
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: /^What are you craving in/ })).toBeVisible();
  await page.goto("/genie");
  await expect(page.getByRole("heading", { name: "Genie" })).toBeVisible({ timeout: 30_000 });
}

const replies = (page: Page) => page.getByTestId("msg-assistant");
const mic = (page: Page) => page.getByRole("button", { name: "Speak your message" });

async function typeAndSend(page: Page, text: string) {
  const before = await replies(page).count();
  await page.getByLabel("Message Genie").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(replies(page)).toHaveCount(before + 1, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
}

test("spoken words go into the box and wait for Send; replies can be read aloud", async ({
  page,
}) => {
  await mockSpeech(page);
  await signUp(page, 500);
  await page.evaluate(() => (window.__say = "search dosa"));
  await mic(page).click();
  // Recording state is visible and announced, then the transcript lands in the input.
  await expect(page.getByTestId("voice-status")).toBeVisible();
  await expect(page.getByLabel("Message Genie")).toHaveValue("search dosa");
  await expect(replies(page)).toHaveCount(0); // auto-send is off by default

  // Voice settings sit behind one icon (redesign v3).
  await page.getByRole("button", { name: "Voice settings" }).click();
  await page.getByLabel("Read replies aloud").check();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(replies(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__spoken.length)).toBe(1);
  const spoken = await page.evaluate(() => window.__spoken[0]!);
  expect(spoken).toContain("search_restaurants");
  expect(spoken).not.toContain("How I did this"); // never the trace
});

test("auto-send never sends a spoken yes for an over-budget order: it needs a tap", async ({
  page,
}) => {
  await mockSpeech(page);
  await signUp(page, 300);
  await page.getByRole("button", { name: "Voice settings" }).click();
  await page.getByLabel("Send when I stop speaking").check();

  // Auto-send works for an ordinary request.
  await page.evaluate(() => (window.__say = "add 2 D0001"));
  await mic(page).click();
  await expect(replies(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();

  await typeAndSend(page, "preview");
  await expect(page.getByTestId("ack-notice").last()).toContainText("over your budget");
  await expect(page.getByTestId("tap-to-confirm")).toBeVisible();

  // A spoken "haan ji" is held in the box, not sent.
  await page.evaluate(() => (window.__say = "haan ji"));
  await mic(page).click();
  await expect(page.getByLabel("Message Genie")).toHaveValue("haan ji");
  await page.waitForTimeout(800);
  await expect(replies(page)).toHaveCount(2);
  await expect(page.locator('[data-tool="place_order"]')).toHaveCount(0);
});

test("voice errors are explained, and Esc stops listening", async ({ page }) => {
  await mockSpeech(page);
  await signUp(page, 500);
  await page.evaluate(() => (window.__sayError = "not-allowed"));
  await mic(page).click();
  await expect(page.getByTestId("voice-status")).toContainText("Microphone access is blocked");

  await page.evaluate(() => {
    window.__sayError = undefined;
    window.__sayHold = true;
  });
  await mic(page).click();
  const stop = page.getByRole("button", { name: "Stop voice input" });
  await expect(stop).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(mic(page)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("voice-status")).toHaveCount(0);
});

test("without speech support the mic is replaced by an explanation", async ({ page }) => {
  await mockSpeech(page, { supported: false });
  await signUp(page, 500);
  await expect(page.getByTestId("mic-unsupported")).toBeVisible();
  await expect(page.getByTestId("mic-unsupported")).toHaveAttribute("title", /isn't supported/);
  await expect(mic(page)).toHaveCount(0);
});

test("voice errors are calm notes: dismissible, cleared by typing or after 6 s", async ({
  page,
}) => {
  await mockSpeech(page);
  await signUp(page, 500);
  // Nothing is shown before the mic is pressed.
  await expect(page.getByTestId("voice-status")).toHaveCount(0);
  await page.evaluate(() => (window.__sayError = "network"));
  const status = page.getByTestId("voice-status");

  await mic(page).click();
  await expect(status).toHaveText("Voice input isn't available right now. You can type instead.");
  await expect(status).toHaveClass(/bg-warning-soft/);
  await expect(status).not.toHaveClass(/destructive/);
  await page.getByRole("button", { name: "Dismiss voice message" }).click();
  await expect(status).toHaveCount(0);

  await mic(page).click();
  await expect(status).toContainText("isn't available");
  await page.getByLabel("Message Genie").pressSequentially("p");
  await expect(status).toHaveCount(0);

  await mic(page).click();
  await expect(status).toContainText("isn't available");
  await expect(status).toHaveCount(0, { timeout: 8_000 });
});

test("voice language follows the chat: hi-IN after a Hinglish message", async ({ page }) => {
  await mockSpeech(page);
  await signUp(page, 500);
  await page.getByRole("button", { name: "Voice settings" }).click();
  const lang = page.getByLabel("Voice language");
  await expect(lang).toHaveValue("en-IN");
  await typeAndSend(page, "kuch teekha khana hai");
  await expect(lang).toHaveValue("hi-IN");
});

test("when Chrome's online speech service is down, one click switches to on-device voice", async ({
  page,
}) => {
  await mockSpeech(page);
  await signUp(page, 500);
  await page.evaluate(() => {
    window.__sayError = "network";
    window.__onDevice = "downloadable";
    window.__say = "paneer under 250";
  });
  const status = page.getByTestId("voice-status");
  await mic(page).click();
  await expect(status).toContainText("can't reach its online speech service");
  // The offer stays (no 6 s auto-clear) until used or dismissed.
  await page.waitForTimeout(6_500);
  await page.getByRole("button", { name: "Use on-device voice" }).click();
  await expect(page.getByLabel("Message Genie")).toHaveValue("paneer under 250");
  expect(await page.evaluate(() => window.__installed)).toEqual(["en-IN"]);
  await expect(status).toHaveCount(0);

  // The choice is remembered: the next tap listens on the device straight away.
  await page.getByLabel("Message Genie").fill("");
  await page.evaluate(() => (window.__say = "dal makhani"));
  await mic(page).click();
  await expect(page.getByLabel("Message Genie")).toHaveValue("dal makhani");
});

test("no on-device option where the browser can't do it", async ({ page }) => {
  await mockSpeech(page);
  await signUp(page, 500);
  await page.evaluate(() => {
    window.__sayError = "network";
    window.__onDevice = "unavailable";
  });
  await mic(page).click();
  await expect(page.getByTestId("voice-status")).toHaveText(
    "Voice input isn't available right now. You can type instead.",
  );
  await expect(page.getByTestId("voice-on-device")).toHaveCount(0);
});

test("Stop always turns the mic off, even if the recogniser never ends, and keeps the words", async ({
  page,
}) => {
  await mockSpeech(page);
  await signUp(page, 500);
  await page.evaluate(() => {
    window.__sayHold = true;
    window.__stuck = true;
    window.__say = "paneer tikka";
  });
  await mic(page).click();
  await expect(page.getByTestId("voice-status")).toContainText("paneer tikka");
  await page.getByRole("button", { name: "Stop voice input" }).click();
  // The fake never reports an end; we cut it off after a short grace period.
  await expect(mic(page)).toBeVisible({ timeout: 3_000 });
  await expect(page.getByLabel("Message Genie")).toHaveValue("paneer tikka");
  await expect(page.getByTestId("voice-status")).toHaveCount(0);
});
