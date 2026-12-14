# ChampBeam Intranet: open blockers

Updated 2026-11-25. The intranet is live at https://champbeam-intranet.deep-ae0.workers.dev, and the BRD section 13
acceptance checklist passes 10/10 against it (`INTRANET-P0-ACCEPTANCE-LIVE.md`). Since 2026-11-25 it answers only
requests from the office network (B12). Every other item is a feature that stays off, or a limit that stays in place,
until the owner acts. Commands run from `worker/`.

## Inputs from people outside the build

| # | Blocker | Owner | Until it clears | To clear it | Status |
|---|---|---|---|---|---|
| B1 | R2 API token for `champbeam-intranet-files` | Deep | Uploads stream through the Worker and are capped at 100 MB | `wrangler secret put R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY --env intranet`, then add a bucket CORS rule that allows `PUT` from the intranet origin | Open |
| B2 | IT sign-off on file storage in Cloudflare R2 (NFR-2, OQ-2) | Nandish, raised by Deep | Files already live in R2 on Deep's account. The BRD recommended an IT-owned disk, and this has not been formally accepted | A written OK from IT. No code change | Open |
| B3 | ClamAV (clamd) host reachable from Cloudflare (SUB-5, OQ-5) | Nandish | Every file shows "Not scanned", and reviewers decide without a scan | Expose clamd, for example through a Cloudflare Tunnel, then `wrangler secret put CLAMD_HOST --env intranet` (and `CLAMD_PORT` if it isn't 3310) | Open |
| B4 | Home for the Clef scorer (AGT, OQ-6) | Deep, Chief | The review agent cannot be switched on, so every file is reviewed by hand | `wrangler secret put CLEF_URL --env intranet` and `CLEF_TOKEN`. An Admin then turns the agent on in Administration | Open |
| B5 | Agent pass mark | Deep | Even with Clef connected, nobody has decided what benchmark agreement is good enough to let the agent decide | Run Administration → Agent benchmark, and Deep picks the threshold | Blocked by B4 |
| B6 | Jev API key (OQ-9) | Nandish | Jev is not offered as a scorer | `wrangler secret put JEV_API_KEY --env intranet` and `JEV_SIGNOFF_REF` | Open |
| B7 | GlitchTip DSN (NFR-7) | Deep (stack owner) | Errors go only to Cloudflare Workers Logs | `wrangler secret put GLITCHTIP_DSN --env intranet`. No redeploy needed | Waiting for the stack |
| B8 | Grafana OTLP endpoint (NFR-7) | Deep (stack owner) | Logs can be read in the Cloudflare dashboard only | Add an OTLP destination under Workers → Observability, reference it in `env.intranet.observability.logs.destinations`, redeploy | Waiting for the stack |
| B9 | Admin handover to IT (ACC-1) | Harshil, Nandish | Harshil is the only Admin | Harshil invites Nandish as Admin and Reviewer from Administration. Nandish then decides whether Harshil keeps Admin | Open |
| B10 | Custom domain (optional) | Deep | The app is served on `*.workers.dev` | Add a Worker route, set `FRONTEND_URL`, `BETTER_AUTH_URL` and `REDIRECT_BASE_URL` to it in `wrangler.jsonc`, redeploy | Optional |
| B11 | FortiGuard web filter blocks the intranet hostname (found and pinpointed 2026-11-23) | Nandish | On the office Wi-Fi network the office FortiGate blocks `champbeam-intranet.deep-ae0.workers.dev` as category "Web Hosting". Over HTTPS the block shows up as an untrusted Fortinet certificate, and Chrome offers no bypass on `.dev` addresses. Over plain HTTP the "Web Page Blocked" page is readable. The block follows the hostname, not the IP. `champbeam.com` is blocked too ("Web-based Applications"), so a custom domain (B10) does not avoid it by itself | A web filter exemption (URL filter entry or rating override) for `champbeam-intranet.deep-ae0.workers.dev`. If B10 goes ahead, the same for the new domain | Confirm with IT. On 2026-11-25 the site loads in Chrome on the office Wi-Fi, but command-line requests and `wrangler tail` from the same network still get the block page, so an exemption for that network is not confirmed |
| B12 | Complete list of office public IP addresses for the network restriction | Nandish | The restriction is on since 2026-11-25 with one address, the one the office Wi-Fi leaves through. Anyone who leaves the office through another address (a second internet line, another internal network) is refused. The VPN (Cloudflare WARP) is refused too: its exit addresses are shared and change, so they cannot be listed | Nandish confirms the full set of office exit addresses, then `wrangler secret put INTRANET_ALLOWED_IPS --env intranet` with all of them. To switch the restriction off: `wrangler secret delete INTRANET_ALLOWED_IPS --env intranet` | On with one address; list to confirm |
| B13 | Email verification through Cloudflare Access (built 2026-12-07, on since 2026-12-14) | Deep or IT (whoever owns the Access application) | A Cloudflare Access login now covers the whole intranet hostname, so people pass an email check on every visit and then sign in again. The code that uses Access only to verify an email once (first sign-up and forgotten passwords) is built but off | Change the Access application to cover only `/verify` and `/api/v1/intranet/verify/*`, with a short session duration (15 minutes or less). Confirm what its policy lets through (everyone it lets through can join as a Member) and its login method, and give the AUD tag. Then deploy and set `INTRANET_ACCESS_TEAM_DOMAIN` and `INTRANET_ACCESS_AUD` (`wrangler secret put --env intranet`). To switch it off: delete either secret | On since 2026-12-14 with Access still over the whole hostname: new people pass Access, create their own account (Member, `@championsmail.com` only unless invited) and sign in with a password. Optional later: the Access owner narrows the application to `/verify` so day-to-day sign-in needs only the password, and confirms the policy and login method |

## On the build side

| # | Item | Status |
|---|---|---|
| E1 | Pull request from `feat/intranet-cloudflare` to `main` | Not opened yet. Harshil opens it |
| E2 | Throwaway "Acceptance" orgs left in the live database by the acceptance runs | Harmless: `INTRANET_ORG_IDS` locks them out. Delete them if a clean database is wanted |
| E3 | Smoke-test accounts in the live Champions Group org, all member and Reviewer: `it.smoketest@championsmail.com` ("HK", password lost), `it.smoketest2@championsmail.com` ("harshil", added 2026-11-23, password lost) and `it.smoketest3@championsmail.com` ("hi", added 2026-11-25) | Deactivate all three from Administration once Nandish is in (B9) |
| E4 | Live ran the build from `8c2d296` until 2026-11-25 | Done 2026-11-25: redeployed from `feat/intranet-office-network` (`8540fd3`). The intranet env has no `send_email` binding, so password reset stays off there |

## Not built in v1, by decision

| Item | Why | What it needs |
|---|---|---|
| REL-8, one-time links for people outside the company | OQ-1 ruled members only for v1 | An email sender (Resend) and a new decision on OQ-1 |
| Self-service password reset | No email sender. An Admin re-invites anyone locked out | The same email sender |
| One-year decision-log pruning (OQ-7) | The log is append-only by design. Pruning was ruled an operator job | A runbook, if IT wants rows older than a year removed |

## Done on 2026-11-11

- Cloudflare access: wrangler logged in to Deep's account. The D1 database, R2 bucket, secrets and cron are in place.
- First Admin seeded (Harshil). The deployment is locked to the "Champions Group" org.
- NFR-7 built: the GlitchTip reporter and the SPA error intake. It turns on with B7 and B8.

## Done on 2026-11-13

- Merged `main` into `feat/intranet-cloudflare`. Intranet tests 56/56, frontend intranet and auth tests 17/17, typecheck clean.
- Manual smoke test on the live intranet through the UI: Admin invited a test IT account as Reviewer, it accepted, a file was
  submitted to it, reviewed, approved and released, then downloaded. The submitter saw "Opened", and "Verify chain"
  reported the decision log intact (9 rows). Next: the same run with Nandish and a real colleague.

## Done on 2026-11-23

- Local checks on `51216ff`: intranet Worker tests 56/56, frontend intranet tests 16/16, typecheck and lint clean.
- The live site was unreachable at about 19:00 IST and again from 20:22 IST because of B11. In between it served
  Cloudflare's own certificate and the send test below ran; which network the machine was on in that window is not
  recorded.
- Manual send test on the live intranet through the UI, two files:
  - Harshil submitted a file to HK. The queue refused to let Harshil approve it ("another Reviewer must decide it").
    The new `it.smoketest2` Reviewer approved and released it. It was not downloaded, because HK's password is lost;
    its access ends after 7 days.
  - `it.smoketest2` submitted a file to Harshil. Harshil approved, released and downloaded it. The downloaded file's
    SHA-256 matched the original, the Inbox showed "Opened", and the log has the "opened by recipient" row.
- "Verify chain" reported the decision log intact (21 rows).
- Seen once, not investigated: straight after the download the Inbox still showed "Not opened"; it showed "Opened"
  after a reload.
- Built the office network restriction (`worker/src/intranet/network.ts`, `INTRANET_ALLOWED_IPS`, described in
  `INTRANET.md`) on branch `feat/intranet-office-network`. It is off until B12 supplies the addresses, and it is not
  deployed yet.

## Done on 2026-11-25

- Redeployed live from `feat/intranet-office-network` (`8540fd3`). Before it: typecheck clean, intranet Worker tests
  71/71, no database migration pending.
- Send test on the new build through the UI, with the restriction still off, two files:
  - Harshil submitted a file to `it.smoketest2`. The queue refused to let Harshil decide it. The new `it.smoketest3`
    Reviewer approved and released it. It was not downloaded, because that account's password is lost; its access
    ends after 7 days.
  - `it.smoketest3` submitted a file to Harshil. Harshil approved, released and downloaded it. The downloaded file's
    SHA-256 matched the original and the Inbox showed "Opened" straight away.
  - "Verify chain" reported the decision log intact (34 rows).
- Switched the network restriction on (`INTRANET_ALLOWED_IPS`, one address: the office Wi-Fi's public address).
  - From the office Wi-Fi with the VPN off, the site loads in the browser.
  - From outside (VPN on): the pages, `/health`, the auth and intranet API, and a POST all return 403 with the
    refusal message. A request that sent the office address in `X-Forwarded-For` and `X-Real-IP` was refused too.
    Files under `/assets/` still load, as described in `INTRANET.md`.
  - Each refusal is in Workers Logs with the address, the method and the path without its query string.
- Not tested yet: a signed-in browser session opened from outside, and switching the restriction off and on again.
