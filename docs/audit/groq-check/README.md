# Groq fallback check (final audit, 23 Dec 2026)

Not an official eval run. `LLM_PROVIDER=groq LLM_MODEL=openai/gpt-oss-120b pnpm eval --ids 5,104 --delay 2`
against a local `next start`, to see whether Groq alone can serve Genie.

| Intent | Result |
|---|---|
| #5 | Turn 2 failed with HTTP 413 from Groq (request too large). 5 calls, 26,521 input tokens. |
| #104 | First attempt 429. The retry ran but failed its checks: after 4 searches Groq said nothing fits under ₹200. |

Cause: Groq's free plan allows 8K tokens per minute and 100 requests per day for
`openai/gpt-oss-120b` ([rate limits](https://console.groq.com/docs/rate-limits)).
One Genie call sends about 4K tokens before any history (system prompt ~9.6K chars,
10 tool definitions ~7K chars), and each search result adds ~11K chars.

Measured per call: each tool result reaches the model once (the MCP client sends the
`content` text only, and every Genie wrapper keeps `toModelOutput`). There was no
duplicated text to trim. Even a halved request (~2K tokens × 5 calls per turn)
would exceed 8K TPM, so trimming cannot make the free plan work.

Decision: a third Gemini key (another Google project) now comes before Groq
(`GOOGLE_GENERATIVE_AI_API_KEY_3`, commit `aa6e1b4`). Groq stays as the last try;
it only helps on a paid plan.
