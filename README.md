# WarmLink · Winter blanket dispatch

**[Try the four-step demo on AWS](https://pozztokyq4.execute-api.ap-southeast-2.amazonaws.com/#demo)** · [Project writeup](docs/submission.md) · [Architecture](docs/architecture.md) · [Verification](docs/audit.md)

Both shelters close in 20 minutes. Asha can reach either one, but Kabir can only reach North. If Asha takes the nearest trip, Lake gets nothing. WarmLink sends Kabir to North and saves Asha for Lake. Both shelters get their blankets.

![The nearest-first plan covers 10 of 20 blankets. Sending Kabir to North in 12 minutes and Asha to Lake in 18 covers all 20.](docs/routes.svg)

WarmLink helps a winter relief coordinator assign one hub’s blankets to shelters before they close. It shows which volunteers can arrive on time, how much they can carry and who would lose coverage if a plan changes. The public demo and planner work without an account. Only the shared inventory board needs sign-in.

## What happens when a driver cancels?

In the Delhi example, five shelters ask for 140 blankets. The hub has 120.

| Plan | Blankets scheduled on time | What changed |
| --- | ---: | --- |
| Original | 120 | Kabir takes 30 to Karol Bagh. |
| Keep surviving trips | 90 | Kabir cancels and Karol Bagh loses its entire delivery. |
| Replan | **115** | Arjun and Neha cover Karol Bagh. Dev takes Daryaganj. Civil Lines loses six blankets. |

The new plan adds **25 blankets** over the surviving trips. It fills every Critical and High request. Five blankets remain at the hub because each driver can take only one trip. All locations, times and results are fictional. WarmLink sends no messages to volunteers.

## Where AWS fits

The [hosted app](https://pozztokyq4.execute-api.ap-southeast-2.amazonaws.com/) runs on AWS in Sydney. A coordinator can plan locally, then choose **Cloud** to share a copy with teammates.

- **Amazon Cognito** signs coordinators in. **Amazon API Gateway** checks their access tokens.
- **AWS Lambda** serves the web app and recomputes each reservation from current inventory. **Amazon DynamoDB** accepts a change only against the expected board revision. In a live two-user test, one request succeeded and the other received a conflict. Only one load was reserved.
- **AWS CloudFormation** defines the stack. **Amazon S3** stores private deployment packages and **Amazon CloudWatch** holds application logs.

[Read the AWS deployment guide](docs/deployment.md) or [follow the demo script](docs/demo.md).

## Run locally

Use Node.js 22.18 or later and npm. Run these commands from the repository root. No AWS credentials are needed.

```sh
npm ci
npm run check
npm run dev
```

Open the local address printed by Vite. For offline use, `npm run check` generates `dist/WarmLink.html` with fonts, icons and styles included. Open that file directly in a browser. Dispatch, Compare and History work without AWS credentials. Browser storage keeps the latest 12 runs when available. The standalone copy and development server leave cloud sharing off.

## Try the planner

1. Choose **Last two deliveries**. Open **Compare**. Two drivers have ten blankets each. Nearest-first plans ten on time, WarmLink plans twenty.
2. Return to **Dispatch** and click **Lake shelter**. Asha can get there in 18 minutes. Kabir would take 30. Only Asha can meet its 20-minute cutoff.
3. Open **Edit inputs**, set fog delay to **3** and choose **Run optimizer**. Lake now misses by one minute. The planner reports the shortfall and leaves ten blankets in stock.
4. Choose **Delhi winter drive**. Compare the two plans. Both start with the same 120 blankets and 140 requested. The optimizer serves Kashmere Gate first, then balances the shortfall between the two Standard sites.
5. In **Edit inputs → Volunteers**, make Asha unavailable. Re-run and open Kashmere Gate. Every other available driver misses the deadline. **Reset sample** in the editor restores the original values before you run again.

**Export CSV** includes each shelter, including unserved ones. When several drivers serve one shelter, requested and allocated totals appear once. Sum the Load column for all trips. **History** shows starting stock for each run. Opening one recomputes the plan from its saved inputs. An edited sample has **· edited** beside its name. Pick the plain sample again to restore its original inputs.

## Respond to a disruption

1. Pick **Delhi winter drive** in Dispatch. Choose **Replan → Volunteer cancels → Kabir Singh**. Check the number of blankets on surviving trips and the proposed changes to each driver’s load.
2. Choose **Apply new plan**. The map marks changed quantities and a dashed route to Civil Lines. Use the arrows to cycle between shelters. Select Karol Bagh and use **Replan without** to see how the solution depends on each assigned driver.
3. Choose **Undo** to restore the previous inputs. Try adding eight minutes of fog or an earlier closing time. Previewing an event leaves the active plan alone until you apply it.
4. On a shared board, **Replan** works on available inventory. The team sees accepted changes after a refresh. A conflicting update leaves existing reservations in place. Cloud changes have no local Undo.

## Try a shared board

Use the hosted build for this walkthrough. See [Deployment and testing](docs/deployment.md) for setup and checks.

1. Choose **Last two deliveries** in **Dispatch** and set the fog delay to zero.
2. Open **Cloud → Sign in with Cognito**. Sign in or create a demo account. Choose **Create board** or **New board** and confirm. This uploads a copy of the current inputs, including names. Later planner edits stay local.
3. In **Share**, copy the private key to a trusted teammate. They can sign in and choose **Join board** or **Boards** to enter it. Anyone signed in with the key can read the board and update any trip.
4. **Reserve** Asha’s trip. Ten of the twenty blankets are now held. Use **Refresh** on the other device to check the change.
5. **Release** the reservation to return the ten blankets and free Asha. Reserve again and choose **Mark delivered** to record a full delivery. This final action locks the trip. Ten blankets remain available.

Check the eight-character board label when switching between boards with the same name. Only the full private key in **Share** can be used to join. The board checks for changes every 15 seconds while visible and idle. A conflict refreshes the board for review. Boards expire after 14 days without a successful change. This browser remembers recent board keys even after sign-out. Use a private window on a shared device and keep keys out of screenshots.

## Read the code

| File | Responsibility |
| --- | --- |
| [Engine](src/engine/) | Input checks, exact solver, nearest-first baseline and warnings |
| [Replanning](src/engine/incident.ts) and [explanations](src/engine/explain.ts) | Compare surviving trips, recompute assignments and measure the effect of losing a driver |
| [Guided demo](src/Demo.tsx) and [preview](src/Replan.tsx) | Walk through both scenarios and preview changes |
| [Sample inputs](src/scenarios.ts) | Three fictional dispatch batches |
| [Editor](src/Editor.tsx) and [map](src/CityMap.tsx) | Change inputs and inspect routes |
| [Plan insights](src/Insights.tsx) | Compare plans and explain eligibility |
| [Cloud panel](src/CloudPanel.tsx) and [client](src/cloud/client.ts) | Sign-in, board sharing and updates |
| [Cloud handler](src/cloud/app.ts) and [plan handler](src/handler.ts) | Serve the app and process protected requests |
| [Store](src/cloud/store.ts) and [remaining inventory](src/cloud/remaining.ts) | Commit a board revision and recalculate free stock |
| [CloudFormation template](infra/warmlink.yaml) | Define the AWS resources |

Read the [algorithm and decision record](docs/algorithm.md) and [architecture](docs/architecture.md).

## Verify the result

The [GitHub Actions workflow](.github/workflows/checks.yml) runs local checks on pushes to main and pull requests. It has read-only repository permissions and does not deploy infrastructure. The complete local audit also needs Python 3, zip and unzip.

- `npm test` includes 1,000 small generated batches checked against an independent exhaustive solver. [Cloud tests](tests/cloud.test.ts) simulate DynamoDB conditional writes and API Gateway claims, including concurrent reservations, retries, expiry and delivery.
- `npm run check` runs tests, typechecks the project, builds the app and runs the local smoke check. No network is needed after installation.
- `npm run cloud:build` also packages the cloud handler and web page into `build/cloud.zip`. This needs the `zip` command and leaves deployment as a separate step.
- `npm run audit:disruptions` independently verifies changed assignments, surviving trips, comparisons with and without each assigned driver, and the deciding factor in each explanation.
- `npm run audit` runs additional optimizer and adapter checks. With Python 3, `npm run audit:csv` verifies exported rows and `npm run audit:mutations` checks that tests reject intentional defects in temporary copies.

The [Day 1 verification report](docs/verification.md) records the original planner checks. The local cloud tests use simulated events. For checks against a deployed stack, follow [Deployment and testing](docs/deployment.md).

## Scope and credits

Each batch has one hub, up to seven volunteers and six shelters, and at most one trip per volunteer. The limits are 600 blankets in stock, 100 per driver and 100 per shelter. A single Critical blanket can outweigh many Standard ones. Review this priority rule with a coordinator before any operational use. Separate boards track independent copies of stock. Use one shared board per physical inventory.

The [WeMakeDevs Winter Hacks **Blanket Run** prompt](https://www.wemakedevs.org/aws/winter#ideas) inspired WarmLink. OpenAI Codex assisted with design, implementation, documentation and testing. The interface uses React, Lucide, Inter and Manrope. The backend uses the Apache 2.0 licensed [AWS SDK for JavaScript v3](https://github.com/aws/aws-sdk-js-v3). TypeScript, Vite and esbuild provide the build tooling. The repository includes [third-party notices for the browser build](THIRD_PARTY_NOTICES.txt).
