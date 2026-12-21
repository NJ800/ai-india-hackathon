---
description: Test-first implementation of a rule or feature
argument-hint: <what to build, e.g. "allergen check in add_to_cart">
---

Build this test-first: $ARGUMENTS

1. Read only the relevant service/tool files and the matching section of .claude/project/BUILD_PROMPT.md.
2. List the behaviours as test cases: normal case, invalid/missing input, boundaries (exactly at the limit, one over), failure cases, other-user access, and fail-closed cases (missing data). Show me the list.
3. Write those tests. Run them and confirm they FAIL for the right reason (show the output). A test that passes before implementation is testing nothing; fix it.
4. Implement the smallest code that makes them pass. Keep rules in `src/server/services/`.
5. Run the tests until green, then run related test files for regressions.
6. Never change a test's expectation to make it pass unless the expectation was wrong; if so, say why.
7. Report: tests added, actual pass/fail output, and a 2–3 line plain explanation of the implementation.
