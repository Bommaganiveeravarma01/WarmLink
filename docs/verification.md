# WarmLink · Day 1 verification

**17 December 2026 · Local prototype**

See the [Days 1–3 audit](audit.md) for the current planner, shared inventory and AWS results.

The solver matched the tested optimization policy in every checked case. The review identified defects in presentation, history and request handling. The production optimization algorithm and the priority policy were unchanged.

## Results

| Layer | Check | Result |
| --- | --- | --- |
| Regression suite | Solver, inputs, API, history, coordinates and export | 23 passed, 0 failed |
| Exhaustive reference | 1,000 seeded small batches with up to four drivers and four shelters | All matched |
| Boundary grid | 58,320 cases with two drivers, two shelters, every priority pair and all combinations of early, on-time and late routes in the defined grid | All matched |
| Independent optimization | 10,000 additional seeded batches plus the three presets | 10,003 matching objectives, including 154 at maximum dimensions |
| Feasibility | Stock, site demand, unique assignments, capacities, availability, travel, deadlines, tier totals and reported coverage | Passed for both planners on the independent set |
| Fault detection | Unmodified control plus nine deliberately incorrect copies of the solver | Control passed. Tests rejected all nine faulty copies |
| Compiled Lambda entry point | Local proxy event plus 164 additional checks of valid and invalid fields | Passed |
| CSV | Python CSV parser, 253 batches, 880 rows | Totals reconciled, including 84 multi-trip and 469 unserved shelter groups |
| Build | TypeScript, production bundle, local Lambda invocation, standalone HTML and fresh installation from source ZIP | Passed |

The sets above exercise different properties and can overlap. Matching means the same optimal objective under the stated rules. Several driver assignments can tie.

### How the checkers differ

The production solver chooses destinations, prunes branches and allocates units by marginal cost. The small checker enumerates the allowed shipment quantities for each driver directly. The larger checker visits shelters instead and uses dynamic programming over driver subsets and stock. It calculates the penalty from remaining demand with exact integer arithmetic. A separate loop recomputes the nearest-first trips. None of the reference algorithms calls the production search to compute the expected plan.

The two-driver grid varies each travel time from one to three minutes with a two-minute deadline, each capacity and need from one to two, stock from zero to four and both priority levels independently across the three categories. The separate fault test changes deadline inclusion, fog, priority, balance, inventory, availability, travel cost, destination and the final trip-count tie break. Each change is applied in isolation to a temporary copy.

### What more accurate means

In the independent set, the optimizer scheduled more blankets than nearest-first in 2,199 batches, the same number in 7,371 and fewer in 433. The latter cases reflect the strict priority rule. With one volunteer, one Critical blanket can outrank ten Standard blankets. A coordinator must decide whether this policy is appropriate. The synthetic distribution does not estimate real-world benefits or predict acceptance by a shelter.

## Corrections and browser checks

- A shelter keeps its map location when an earlier shelter is removed. The route and marker share the same stable position.
- Invalid entries now show a visible alert outside the scrolling editor. Tested at 360 × 700 with negative stock. Primary controls, pins and metric text have stronger contrast.
- Shelter details distinguish proposed loads from completed loading. With zero stock, on-time availability no longer implies a feasible delivery.
- Each saved record is validated separately. Other tabs receive updated history and new runs use the latest stored list. Simultaneous browser writes are still best-effort. At this stage, only the local planner existed.
- The adapter rejects damaged Base64, invalid UTF-8 inside Base64 and nonboolean encoding flags. It accepts an encoded body of exactly 65,536 bytes and rejects one byte more.
- A test labelled Standard actually used High. The fixture now explicitly checks the intended Critical versus Standard choice.
- In the browser, adding two minutes of fog to Last two deliveries kept all 20 on time. Three minutes reduced the plan to 10. Heavy fog allocated 45 of 100. A custom six-site, seven-driver plan assigned 150 of 150. The CSV download event, help, map zoom, recenter, expanded map, stock edits, cancellation, history reload and cross-tab updates were exercised.

## Reproduce

From the extracted project with npm, Node.js 22.18+ and Python 3 installed, run

```sh
npm ci
npm run audit
npm run audit:csv
npm run audit:mutations
```

The source tests also passed on Node.js 24.24.0 and 26.13.1. The local checks do not cover cloud permissions, live API Gateway delivery, shared inventory, routing data or multi-user reservations. The supported model has one hub, one destination per driver, up to seven volunteers and six shelters. See [the algorithm](algorithm.md) and [architecture](architecture.md).
