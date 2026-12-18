# WarmLink verification report

**18 December 2026 · Sydney · [Open the guided demo](https://pozztokyq4.execute-api.ap-southeast-2.amazonaws.com/#demo)**

## Final GitHub review

The final suite contains **58 tests**. Two [Delhi board tests](../tests/cloud.test.ts) extend the earlier 56. They replay the shared inventory decisions in the [demo script](demo.md) using the real store with an in-memory DynamoDB client.

| Scenario | Verified outcome |
| --- | --- |
| Asha holds 40 blankets. Fog adds eight minutes. | The update is rejected. The board still has 40 reserved, 80 available and no extra write. |
| Kabir cancels before any reservation. | Arjun reserves 20 blankets and Neha reserves 10 for Karol Bagh. Recording all five revised trips as delivered accounts for 115 blankets, with five still at the hub. |

The final AWS check used two temporary accounts and two fictional boards. A concurrent reservation returned one success and one conflict. Both accounts were deleted. The test also checked the saved delivery estimate after further fog. Both the browser and the Lambda handler use the same code as the deployed release.

The [GitHub workflow](../.github/workflows/checks.yml) repeats the local tests, independent checks and build. Live verification is separate because it writes to AWS. See [deployment](deployment.md) for that procedure.

## Earlier review of Days 1–3

The original Day 3 archive passed its 52 tests. A second review found problems in how the app saved delivery estimates, handled stale boards and explained results. The corrected release passed all 56 tests, including four new [browser state tests](../tests/browser-state.test.ts). The allocation algorithm and its priority policy are unchanged.

## What changed

| Problem | Correction and verification |
| --- | --- |
| A completed trip could revert to its original estimate after a weather change. | On AWS, one coordinator reserved an 18-minute trip. After two extra minutes of fog, another coordinator marked it delivered. The record showed 20 minutes and stayed at 20 after three more minutes of fog. This is planned travel time. |
| Two boards with the same name were hard to distinguish. Switching boards in another tab could change which one reopened. | Each tab remembers its selection. An eight-character label distinguishes boards without displaying the private key. The browser state tests check both behaviors. |
| A missing board could leave stale trip controls on screen. A rejected session could leave a coordinator stuck. | In the local browser test, removing the board cleared all reservation controls. Rejecting the session returned the coordinator to sign-in. A delayed rejection cannot end a newer session. |
| A retried action could report a reservation that someone had since changed. | When a saved request has already succeeded and the board has advanced, the app asks the coordinator to review the latest trips. |
| Choosing Neha’s details could instead show Arjun’s impact when both served Karol Bagh. | After applying Kabir’s cancellation, selecting Neha on a 375-pixel screen opened her comparison. |
| Edited examples looked like the originals. | The edited Delhi sample stayed labelled after reload. Choosing the plain sample restored 120 of 140 planned. History lists starting stock. Open a run to see its allocation. |
| The wording could imply that every increase recovered lost blankets. | A preview now compares the new plan with surviving trips. The rehearsal script also distinguishes five shelter requests from the 140 blankets requested. |

## Evidence

| Area | Result |
| --- | --- |
| Day 1 allocation | All 1,000 small exhaustive comparisons, 58,320 two-driver grid cases and 10,003 independent optimization comparisons matched the expected objective. Several trip assignments can tie. |
| Inputs and exports | All 164 compiled handler checks passed. The CSV checker reconciled 880 rows from 253 cases. Tests caught all nine deliberately introduced solver faults. |
| Source archive | A clean install on Node.js 26.13.1 reproduced both Lambda package files byte for byte. Two public responses matched the rebuilt HTML after inserting the expected login metadata and a fresh script nonce. The npm registry reported no known vulnerabilities for the locked dependency versions at review time. |
| Day 2 infrastructure | CloudFormation lint and three Guard rules passed. The update modified the Lambda function and its API integration in place. The stack reached `UPDATE_COMPLETE`. The Lambda code digest matched the tested ZIP. |
| Hosted sign-in configuration | The deployed Cognito client enabled the authorization code flow and the requested email and OpenID scopes. Both the return and logout URLs matched the live application. |
| Day 2 live API | Both anonymous POST routes returned 401. Cognito access tokens worked. Two accounts raced for one trip and received 200 and 409. A retry left one claim. Release, delivery, conflict checks and duplicate disruption handling passed. Both temporary accounts were removed. The two synthetic boards expire after 14 days of inactivity. |
| Day 3 replanning | A deadline check covered 6,945 previews. A separate [audit](../scripts/audit-disruptions.mjs) ran 8,000 generated batches, including 800 with seven drivers, six shelters and limited stock. All 21,308 disruptions and 8,339 volunteer comparisons passed. |
| Public demo | A driver swap changed 10 to 20 on time. In Delhi, 120 were planned before the cancellation, 90 remained and 115 were possible after replanning. The 25-blanket gain is relative to 90. Eight minutes of fog and a ten-minute earlier closing each left 80 on existing trips and 100 after replanning. |
| Layout | The hosted Dispatch page had no horizontal page overflow at 320, 375, 768, 900, 976 and 1,024 pixels. The demo’s first step also fit at 320, 375, 768 and 1,024 pixels. |

The generated checks cover overlapping cases. The disruption checker independently considers integer shipments for each volunteer, retaining the best travel time and trip count for each coverage state. It compares exact priority, fairness and travel objectives. See the [algorithm](algorithm.md) and the [original planner review](verification.md).

**Why more blankets can still be a worse plan.** WarmLink fills Critical demand before High and Standard demand. In 433 of the 10,003 comparison batches, the optimizer scheduled fewer blankets than nearest-first. In 90 disruption cases, the new plan scheduled more blankets than the pre-event plan. Losing a route can force the solver to give up a higher-priority delivery and free capacity for lower-priority ones. Review coverage by priority alongside the total.

## Reproduce the checks

From the extracted project, use Node.js 22.18 or later, npm, Python 3 and zip.

```sh
npm ci
npm run audit
npm run audit:disruptions
npm run audit:csv
npm run audit:mutations
npm run cloud:build
```

The [deployment guide](deployment.md) covers the separate AWS test, which writes synthetic records. The [rehearsal guide](demo.md) gives the exact demo sequence.

## Limits

The live test used synthetic Cognito accounts with email suppressed. The browser reached the hosted sign-in page. A local provider exercised the browser’s code exchange and return to the planner. End-to-end hosted password entry, the real callback and email delivery remain unverified. The sample locations and times are fictional. These checks do not measure real road conditions, sustained traffic or disaster recovery.
