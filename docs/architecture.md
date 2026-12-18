# WarmLink architecture

The planner runs in the browser. Creating a shared board sends a snapshot of its inputs to AWS. The cloud handler recomputes each new reservation against the latest board. See [Deployment and testing](deployment.md) for setup and verification.

```text
Browser
  ├─ Dispatch, Compare, History → TypeScript solver → map, explanations, CSV
  └─ Cloud → Cognito sign-in → API Gateway HTTP API → Lambda
                                                       ├─ plan → solver
                                                       └─ board → solver + DynamoDB
```

## Local planning

The editor keeps changes in a draft until the coordinator runs the optimizer. WarmLink validates the batch, runs the exact solver and nearest-first comparison, and checks which volunteers could arrive on time. The browser saves up to 12 input snapshots. Reopening a snapshot recalculates its plan.

Travel times come from the input matrix plus the fog delay. The six map slots illustrate destinations. Review trip times when changing a site. Deadlines are minutes from a simulated start and stay fixed as time passes. The [algorithm guide](algorithm.md) explains the objective and its limits.

## Day 3 replanning

The same incident validation runs in the browser and the Lambda function. A local preview compares three quantities under the original and revised inputs.

1. **Before** is the current optimized plan.
2. **Without replanning** keeps the original destinations and loads. It removes any trip whose driver is now unavailable or whose new arrival exceeds the revised deadline. Arrival at closing counts.
3. **Replanned** runs the exact solver on the changed inputs. The displayed gain is the third quantity minus the second. The solver still protects higher priorities first. An overall gain is never assumed.

In Dispatch, a shelter shows its assignment, alternatives and the result of removing one assigned volunteer and solving again. Opening a volunteer’s details selects that person first. The guided demo shows a snapshot of its current step. The explanation compares priority totals, the exact imbalance penalty, driver minutes and trip count in that order. An exact tie is labelled as such. Explanations use calculations from the same planner. There is no model-generated justification.

## Hosted access

The [CloudFormation template](../infra/warmlink.yaml) defines one API Gateway HTTP API and a Node.js Lambda function. A private S3 bucket stores release archives. Lambda serves the web page and handles both API routes. The runtime role permits item reads and writes on the board table and logging to the application log group.

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /` | Public | Serve the bundled app with the deployment’s Cognito client ID, sign-in domain and a fresh script nonce |
| `POST /plan` | Cognito access token | Compute a plan and baseline without storing them |
| `POST /board` | Cognito access token and private board key | Create, read or change a shared inventory |

Cognito uses the authorization code flow with PKCE. The browser checks the returned state and holds the access token in session storage. API Gateway validates the JWT for the configured issuer and audience. Lambda also checks the subject, token type and client ID. The Cloud tab calls `/board`. Ordinary Dispatch runs stay in the browser.

The browser generates a random 32-byte key for each new board and sends its 64 lowercase hexadecimal characters in the request body. DynamoDB uses a SHA-256 digest of the key as the partition key. The browser saves recent keys in local storage under the signed-in account. Session storage keeps the active selection for each tab. The eight-character board label comes from a separate hash of a fixed prefix and the key. It helps distinguish similar boards and grants no access. Signing out ends the session and leaves those keys on the device. Every signed-in key holder can change every trip. There are no per-volunteer permissions. Use fictional data and share keys only with trusted teammates.

## Board updates

One DynamoDB item holds the validated batch, current claims, revision, recent request receipts and expiry. The authenticated board route creates each board with a fresh key. Future Dispatch edits can seed a new board with separate stock. All coordinators working with the same physical stock should use the same board.

| Action | Result |
| --- | --- |
| `init` | Accept a new key, a batch with scenario name and hub, and revision zero. Start at revision one with no claims. |
| `get` | Read the board consistently. An absent or expired board returns JSON `null`. |
| `claim` | Recompute the remaining plan on the server and reserve the suggested trip for the requested driver. The server determines the quantity and shelter. |
| `cancel` | Release a reserved trip, restoring the volunteer, stock and outstanding demand. |
| `deliver` | Mark a reserved load delivered. Keep the volunteer committed and deduct the stock just once. |
| `disrupt` | Apply a single validated cancellation, extra fog delay or earlier closing to board inputs. Preserve committed loads and recompute suggestions for remaining inventory. |

Every disruption includes a private board key, revision, request ID and one incident. The three incident shapes are `{kind: "cancelDriver", driver: "d1"}`, `{kind: "delay", minutes: 8}` and `{kind: "closeEarly", shelter: "s0", minutes: 5}`. Minute changes are positive integer increments. The server rejects unexpected incident fields, invalid references and changes outside input bounds. Extra fog applies to every trip. An earlier closing affects a single shelter.

The board preview uses outstanding demand and only free volunteers. The server checks the full updated batch against all claims. A cancellation affecting a committed driver or a change that would make a reservation late returns 409. A held trip retains its booking record while the screen shows the current travel estimate. Marking a trip delivered saves the current planned travel time, including any fog added since booking. It records an estimate. WarmLink does not measure elapsed travel. Later changes leave completed trips untouched. The revised inputs and request receipt share one conditional write. The browser recalculates suggestions, and the server independently recomputes each new claim.

For trip changes the client supplies a driver ID, expected revision and request ID. The server writes the new claims and receipt together only when the stored revision matches and the board is still active. When two different changes race, one can commit. The other receives HTTP 409 and the browser fetches the latest state for review.

The last 64 successful trip or disruption changes have receipts. Repeating the same request returns the current state without another debit. Reusing a retained request ID for a different change returns 409. An older retry with a stale revision also fails. A successful write renews the 14-day lifetime. Reads leave it unchanged. The store hides expired records while DynamoDB removes them asynchronously.

The browser derives available stock by subtracting reserved and delivered loads from starting stock. It removes their drivers from consideration and recomputes suggestions against residual demand. Suggestions hold no stock. The open board polls every 15 seconds while visible and idle, and offers manual refresh. Reservations have no individual timeout. Delivery is final and covers an entire load. A missing board is removed from recent boards. A rejected access token returns the current session to sign-in. A late rejection from an older session leaves a new sign-in intact.

## Planning contract

The local build produces `build/lambda/index.mjs` with the standalone `index.handler` adapter. The cloud package uses `app.handler` in `build/cloud.zip` to route authorized planning requests to the same adapter. [Cloud tests](../tests/cloud.test.ts) inject simulated authorizer claims and an in-memory store client. [The contract check](../scripts/contract.mjs) reads the sample below and invokes the compiled standalone adapter.

The HTTP API uses payload format 2.0. The planner accepts UTF-8 JSON or canonical Base64 when the boolean encoding flag is true. Board requests use plain JSON. Both routes cap the encoded request body at 64 KiB. The core accepts empty volunteer and shelter lists. The editor requires at least one of each and unique display names within each list. The API identifies records by ID.

Example planning request for the two-driver puzzle

```json
{
  "stock": 20,
  "delay": 0,
  "shelters": [
    {"id":"north","name":"North","need":10,"priority":"High","closes":20},
    {"id":"lake","name":"Lake","need":10,"priority":"High","closes":20}
  ],
  "drivers": [
    {"id":"a","name":"Asha","capacity":10,"available":true,"minutes":{"north":8,"lake":18}},
    {"id":"k","name":"Kabir","capacity":10,"available":true,"minutes":{"north":12,"lake":30}}
  ]
}
```

The response contains `plan` and `baseline`. Each reports trips, per-shelter coverage, total allocated, remaining stock, quantities ordered by Critical, High and Standard, and summed driver minutes. The `examined` field counts complete candidates evaluated after pruning. The baseline reports zero.

In this example Asha takes ten blankets to Lake and Kabir takes ten to North. Nearest-first sends only Asha to North. Invalid batches return 400 and oversized bodies return 413. The standalone planning adapter rejects other methods with 405. The cloud dispatcher accepts only its configured routes.
