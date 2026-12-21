---
description: Start or resume a build phase from .claude/project/BUILD_PROMPT.md
argument-hint: <phase number>
---

We are working on Phase $ARGUMENTS.

1. Read `.claude/project/PROGRESS.md` and the matching section of `.claude/project/BUILD_PROMPT.md` (plus §1, §4, §5 which always apply). Don't re-read the whole repo; read only files this phase touches.
2. Give a short plan: files to create/change, tests to add, risks. Then implement without stopping for approval on minor steps.
3. For business rules, follow the `/tdd` steps (failing tests first). For UI/plumbing, write tests alongside code, including negative and boundary cases. Run the narrowest test file after each change.
4. Run `/verify`. Fix until green.
5. For server-side phases, run the `guardrail-reviewer` subagent on the changed files and fix confirmed issues.
6. Update `.claude/project/PROGRESS.md` (status, verification command, next steps) and add plain-language notes to `docs/DECISIONS.md`.
7. Commit with a clear message. Then summarise what was done and explain any non-obvious code so I can defend it in the walkthrough.
