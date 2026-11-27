# Demo video — shot list (max 3 min, ONE unattended run)

Format: screen capture 1280×900, on-screen captions, no narration needed.
The run is real: `npm start -- --once --live` against
sandi215/pr-watchdog-demo, whose open PR carries a deliberately risky diff
(fake AWS-key-like string + dependency bump + shell exec). No human touches
the keyboard mid-run. A failed take is discarded and re-recorded.

## Shots

| Time | Shot | Caption |
|---|---|---|
| 0:00–0:20 | GitHub PR page: the open PR on pr-watchdog-demo with the risky diff. Terminal below. | "A pull request opens. The watchdog is already watching." |
| 0:20–0:45 | Terminal: `npm start -- --once --live`. Diff fetched, heuristics fire on screen (secret, shell exec, dep bump). | "It reads the diff. Four high-severity flags." |
| 0:45–1:10 | Temp clone + `npm test` runs, result shown (pass/fail on screen). | "It clones the PR and runs the tests — in isolation." |
| 1:10–1:40 | LLM triage summary appears; line comment + summary comment posted. Cut to the GitHub PR page showing both comments live. | "Triage done. The comment lands on the PR." |
| 1:40–2:20 | Kill-switch demo: `STOP` file created mid-run, agent halts, trace shows the halt. `STOP` removed, run completes. | "One file stops everything. Mid-run." |
| 2:20–2:50 | Audit trace `runs/*.json` opened on screen; findings + guardrail events visible. | "Every run leaves a receipt. Nothing hidden." |
| 2:50–3:00 | End card: repo URL + "judge can run it in <15 min". | "github.com/sandi215/pr-watchdog — run it yourself." |

## Rules compliance

- One continuous unattended run, not a prerecorded demo over hardcoded outputs.
- The agent really runs against the live demo repo.
- Kill-switch halt is shown, not claimed.
- Upload: YouTube Unlisted. Public visibility is not required by Agentware.
