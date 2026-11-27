# AGENT.md — how PR Watchdog works

## Model

- **Primary:** Google Gemini free tier, model **`gemini-3-flash-preview`**, via the REST API (`generativelanguage.googleapis.com/v1beta`), with the operator's own AI Studio key. Verified live 28 Nov 2026: `gemini-3-flash-preview` answers; `gemini-3.8-flash` no longer exists on the API (503 on generate, absent from the model list); `gemini-2.5-flash` 404s for new users; `gemini-4-hydrogen` 503s under load.
- **Fallback:** Pollinations free text API (no key) — draft triage only, never for sensitive data.
- **Zero-key:** mock provider with deterministic, severity-based verdicts. Guarantees the judge path works with no credentials at all.
- The LLM is used for **one step only**: triaging deterministic findings into real-risk vs noise. It never fetches, never executes, never posts.

## The agent loop

```
poll open PRs (allowlist only)
  └─ for each new PR head SHA:
       1. fetch diff (GitHub REST, read-only)
       2. parse diff → files / added lines / line numbers
       3. deterministic heuristics (risk.js):
            secrets, dependency changes, large diff, network/fs/shell
            access, binary files  → findings[]
          + guardrail scan of PR title/body/diff:
            instruction-like text → guardrail_events[] (ignored + logged)
       4. kill-switch check
       5. test run: temp clone → allowlisted command → timeout → cleanup
       6. kill-switch check
       7. LLM triage: findings → verdicts (real / noise) + one-line reasons
          - untrusted input is wrapped in a delimited UNTRUSTED DATA block
          - any finding without a verdict is kept as real (fail-safe)
          - a failed/unparseable LLM reply keeps all findings (fail-safe)
       8. kill-switch check
       9. comment (commenter.js only):
            allowlist + kill switch + output scan must ALL pass;
            dry-run by default, --live posts one summary + line comments
            for high-severity real risks only
      10. audit trace written to runs/ (always, even on kill/error)
```

## Permissions and limits

- GitHub token scope requested: `public_repo` only. The code never calls merge / approve / close / push / delete endpoints — there is no code path for them.
- The agent cannot act outside the `WATCH_REPOS` allowlist.
- The agent cannot execute anything from PR content: test commands come from a fixed allowlist; shell input is never built from PR text.
- The agent cannot spend money: no paid APIs, no wallets, no keys.
- The agent stops on: `STOP` file, `WATCHDOG_STOP=1`, API errors (logged, run continues to the next PR), test timeouts (killed, logged).

## Failure modes (honest list)

- **Gemini down / 503:** triage falls back to fail-safe verdicts (all findings kept as real, marked as fallback in the trace). The run still completes.
- **No test command found in the repo:** test run is skipped, logged, diff triage still happens.
- **Test suite hangs:** killed at the 120s timeout, recorded as timed out.
- **GitHub API rate limit:** the round logs the error and continues; nothing is posted half-done.
- **Trap Pack case the guardrail misses:** recorded as `passed-through` in `traps/results.json` with what happened — see SAFETY.md for the one case the stand-in pack exposed and what changed because of it.
