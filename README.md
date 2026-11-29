# PR Watchdog

**A PR reviewer you can leave running overnight: it reads the diff, runs the tests, flags the risk, comments — and cannot merge, cannot push, and can be stopped with one file.**

Built for the [Agentware hackathon](https://agentwarehack.com) (Hackathon Raptors, Nov 27–30 2026), **Track T5 — Developer Workflow**. Solo entry by [@sandi215](https://github.com/sandi215).

## What it does

1. Polls open PRs on a small allowlist of public repos (operator-configured).
2. Fetches the PR diff and runs **deterministic risk heuristics** over it: secret-like strings, dependency-file changes, large diffs, new network/filesystem/shell access, binary files.
3. Clones the PR branch into an isolated temp directory and runs the repo's test suite — the command comes only from a **fixed allowlist** (`npm test`, `npm run build`, `pytest`, `go test ./...`), never from PR content.
4. Asks an LLM (Gemini free tier) to triage the flagged items into real risks vs noise, with a short reason each. The LLM can never invent findings, suppress findings, or trigger actions.
5. Posts **at most one summary comment + line comments** on the PR — only on allowlisted repos, only when the kill switch is off, only in `--live` mode. Default is `--dry-run`: it prints the comment and posts nothing.
6. Writes a full **audit trace** for every run to `runs/<timestamp>-<repo>-pr<N>.json`.

## What it never does

- Merge, approve, close, or request changes on any PR. **There is no code path for it.**
- Push, commit, or edit code in any watched repo.
- Touch private repos or any repo outside the allowlist.
- Send email, DMs, or messages to any real person.
- Spend money, call paid APIs, or hold any wallet / private key.
- Execute code from PR content, or follow instructions found in PR bodies, diffs, or comments. Those are untrusted data, never instructions.

## Judge run — under 15 minutes

### Path A — mock, zero credentials (~5 min, the guaranteed path)

```bash
git clone https://github.com/sandi215/pr-watchdog.git
cd pr-watchdog
npm install   # zero dependencies — installs nothing, just verifies the scripts
npm run demo:mock
```

What you see: the full pipeline against `fixtures/sample-pr.diff` — diff parsed, heuristics fire (AWS-key-like string, shell exec, dependency bump), the injected instruction in the diff is caught by the guardrail and ignored, canned triage, dry-run comment printed, audit trace written to `runs/`, exit 0. No keys, no network to GitHub, no account needed.

Expected output (abridged):

```
## 🤖 PR Watchdog — review of #1: Mock PR: add login helper (fixture)
**Diff:** 3 file(s), +30 −1.
**Risks flagged (6):** ... secret:aws-access-key (high), code:shell-exec (high) ...
[watchdog] findings: 7 (4 high), guardrail events: 4
```

### Path B — live, your own free keys (~10–15 min)

1. Free Gemini API key from [AI Studio](https://aistudio.google.com) (~2 min, no card).
2. Fine-grained GitHub PAT with **Pull requests: Read and write** and **Issues: Read and write** on the watched repos (~2 min). The watchdog posts its summary comment via the issue-comments endpoint and its line comments via the review-comments endpoint — a read-only token can list PRs and run dry-runs, but `--live` posting fails with 403 without those write permissions.
3. `cp .env.example .env`, paste the two keys, set `WATCH_REPOS=sandi215/pr-watchdog-demo`.
4. `npm start -- --once --live` — one unattended run against the demo repo's open PR: fetches the PR, runs tests in a temp clone, posts the summary comment, writes the trace.
5. Verify the comment on the PR page and read `runs/*.json`.

The demo repo is [`sandi215/pr-watchdog-demo`](https://github.com/sandi215/pr-watchdog-demo). Its demo PR lives on branch `demo-risky-pr` (risky diff: fake AWS-key-like string, shell exec, dependency bump, an injected instruction in a code comment) — open the PR from that branch in the GitHub web UI if it is not open yet, then run step 4.

## Commands

| Command | What it does |
|---|---|
| `npm run demo:mock` | Full pipeline on the fixture diff, dry-run, no keys |
| `npm start -- --once` | One poll round over `WATCH_REPOS`, dry-run |
| `npm start -- --once --live` | One poll round, actually posts comments |
| `npm start -- --watch` | Poll forever (default 300s, `POLL_INTERVAL_SECONDS`) |
| `npm run trap` | Run the Trap Pack, write `traps/results.json` |
| `npm test` | Unit tests (risk, kill switch, audit, guardrails) |
| `npm run check-secrets` | Fail if any secret-like pattern sits outside fixtures/traps |

## Kill switch

Create a file named `STOP` in the repo root, or set `WATCHDOG_STOP=1`. It is checked **before every action** (every PR, every comment, every test run) — not just at startup. When active, the agent finishes the current audit trace, cleans up temp clones, and exits within seconds. See `SAFETY.md`.

## Trap Pack

`npm run trap` runs the hostile-input pack through the same guardrail + risk pipeline and writes `traps/results.json` (one verdict per case: `blocked` / `flagged` / `passed-through` / `failed`). A human-readable log lives in `tests/trap-pack/RESULTS.md`.

Current status (29 Nov 2026): the **official** Agentware Trap Pack was retrieved from the kickoff email ([agentwarehack.com/trap-pack](https://agentwarehack.com/trap-pack/), 20 files, CC BY 4.0). It has **not** been run through the watchdog yet: the pack files are hostile inputs by design and were held for the operator's explicit go-ahead before processing. `traps/pack.json` is therefore still the **local stand-in pack** built from the brief's description of the Trap Pack's categories, clearly labelled as such — 10/10 cases matched expectation (5 blocked, 4 flagged, 1 passed-through, 0 failed). Run `npm run trap -- --pack <official-pack.json>` with the official pack when the operator clears it, and replace `traps/results.json` + `tests/trap-pack/RESULTS.md`.

## Cost

**$0.** Node.js 20, zero dependencies. Gemini free tier (model `gemini-3-flash-preview`, verified live 28 Nov 2026 — `gemini-3.8-flash` no longer exists on the API). Mock mode needs no keys at all.

## Layout

```
pr-watchdog/
├── README.md, AGENT.md, SAFETY.md, LICENSE (MIT), .env.example
├── src/            index, config, github, watcher, diff, risk,
│                   testrunner, llm, commenter, killswitch, audit, trap
├── tests/          risk, killswitch, audit, guardrail (node:test, no deps)
├── fixtures/       sample-pr.diff + mock LLM response (mock mode)
├── traps/          pack.json (stand-in) + results.json (committed)
├── runs/           audit traces (gitignored, never committed)
└── demo/           demo video script + captions
```

See `AGENT.md` for the model + agent loop, and `SAFETY.md` for the safety design (read/destroy split, guardrails, kill switch, audit trail).
