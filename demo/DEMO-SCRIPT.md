# Demo video — shot list (84 seconds, ONE unattended run)

File: `~/workspace/hackathons/agentware/demo-video/pr-watchdog-demo.mp4`
(1280×900, H.264, 84 s — under the 3-minute limit).

Format: real screen capture (Xvfb + ffmpeg x11grab) of a terminal window.
On-screen caption banners, no narration. No human touches the keyboard
mid-run. A failed take is discarded and re-recorded.

## What the video actually shows

The run is real: the live dry-run harness against the real branch
`demo-risky-pr` on `sandi215/pr-watchdog-demo` — the diff is fetched from
the live GitHub API, the tests run in a temp clone, and Gemini triages
live. The comment the watchdog builds is shown on screen but **not
posted** (dry-run): the GitHub token available in this environment is
read-only and returns 403 on comment posting. The README documents the
fine-grained PAT (Pull requests + Issues: Read and write) the judge needs
for `--live` posting. The demo PR itself is not open yet — the branch
`demo-risky-pr` is ready on the demo repo; open the PR from it in the
GitHub web UI, then run `npm start -- --once --live`.

## Shots (approximate times)

| Time | Shot | Caption |
|---|---|---|
| 0:00–0:05 | Title card: project, track, repo, mode. | "PR WATCHDOG — Agentware T5, Best Kill Switch" |
| 0:05–0:28 | The run: branch head fetched, diff (2 files, +16 −2), 6 findings (4 high), 2 guardrail events (injected instructions in the diff caught), temp clone + `npm test` passes. | "A pull request opens. The watchdog is already watching." / "It reads the diff. Four high-severity flags." / "It clones the PR and runs the tests — in isolation." |
| 0:28–0:44 | Gemini triage (1 noise, 5 real) and the full comment the watchdog would post, printed on screen with the dry-run disclaimer. | "Triage done. The comment is built — dry-run, not posted." |
| 0:44–0:56 | Kill-switch demo: `STOP` file created, agent halts with exit code 2, `STOP` removed. | "One file stops everything. Mid-run." |
| 0:56–1:12 | Audit trace `runs/*.json` opened on screen: outcome, findings, guardrail events, triage verdicts. | "Every run leaves a receipt. Nothing hidden." |
| 1:12–1:24 | End card: repo URL + judge path + kill switch reminder. | "github.com/sandi215/pr-watchdog — run it yourself." |

## Rules compliance

- One continuous unattended run, not a prerecorded demo over hardcoded outputs.
- The agent really runs against the live demo repo (real API, real triage).
- Kill-switch halt is shown, not claimed.
- The dry-run status is stated on screen and in the README — nothing is faked as posted.
- Upload: YouTube Unlisted. Public visibility is not required by Agentware.
