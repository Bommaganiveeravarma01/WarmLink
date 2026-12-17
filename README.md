# WarmLink

WarmLink helps a winter relief coordinator assign blankets before shelters close. Pick a sample, change the stock or trip times, then see who can reach each shelter and where supplies will run short.

**Day 1 · Local prototype · December 17, 2026**
This version computes proposed trips. All examples, travel times and map locations are illustrative. It sends no notifications, updates no inventory and requires no AWS credentials.

## Start here

Open the standalone **WarmLink.html** in a browser, or run the source with Node.js 22.18+ and npm. The development server binds to loopback only.

```sh
npm ci
npm run check
npm run dev
```

Use the local address printed by Vite. The offline file is regenerated at `dist/WarmLink.html` on each build. Fonts, icons and styles are bundled. The last 12 runs are stored locally when browser storage is available. Use fictional data, particularly on shared machines.

## A 60-second walkthrough

1. Choose **Last two deliveries**. Open **Compare**. Two drivers have ten blankets each. Nearest-first plans ten on time, WarmLink plans twenty.
2. Return to **Dispatch** and click **Lake shelter**. Asha can get there in 18 minutes. Kabir would take 30. Only Asha can meet its 20-minute cutoff.
3. Open **Edit inputs**, set fog delay to **3** and choose **Run optimizer**. Lake now misses by one minute. The planner reports the shortfall and leaves ten blankets in stock.
4. Choose **Delhi winter drive**. Compare the two plans. Both start with the same 120 blankets and 140 requested. The optimizer serves Kashmere Gate first, then balances the shortfall between the two Standard sites.
5. In **Edit inputs → Volunteers**, make Asha unavailable. Re-run and open Kashmere Gate. Every other available driver misses the deadline. **Reset sample** in the editor restores the original values before you run again.

**Export CSV** includes each shelter, including unserved ones. When several drivers serve one shelter, requested and allocated totals appear once. Sum the Load column for all trips. **History** reopens earlier inputs and computes a fresh plan using the current engine.

## Read the code

| File | Responsibility |
| --- | --- |
| [src/engine/model.ts](src/engine/model.ts) | Input contract, limits and runtime checks |
| [src/engine/allocate.ts](src/engine/allocate.ts) | Exact solver and nearest-first baseline |
| [src/engine/access.ts](src/engine/access.ts) | Feasibility and single-driver warnings |
| [src/scenarios.ts](src/scenarios.ts) | Three synthetic dispatch batches |
| [src/Editor.tsx](src/Editor.tsx) | Editable stock, delay, demand, priority, drivers and travel times |
| [src/CityMap.tsx](src/CityMap.tsx) | Hand-drawn schematic with inspection, pan and zoom |
| [src/Insights.tsx](src/Insights.tsx) | Eligibility, comparison and explanations |
| [src/handler.ts](src/handler.ts) | Stateless API Gateway event adapter tested locally |
| [tests/allocate.test.ts](tests/allocate.test.ts) | Independent exhaustive checker and fixed examples |
| [tests/integration.test.ts](tests/integration.test.ts) | Handler, warning and CSV checks |

See [Algorithm and decision record](docs/algorithm.md) and [Architecture](docs/architecture.md).

## Verify the result

Read the [Day 1 verification report](docs/verification.md) for test scope, corrections and limitations. Run `npm run audit` for the full optimizer and adapter checks. With Python 3 installed, `npm run audit:csv` verifies exported rows and `npm run audit:mutations` checks that the tests reject intentional defects in temporary copies.

- `npm test` runs the deterministic tests including 1,000 small generated batches. The independent checker enumerates driver destinations **and** quantities and calculates the original objective directly.
- `npm run build` typechecks the project and produces the static web build, a one-file demo and a separate Node.js Lambda bundle.
- `npm run smoke` invokes the compiled handler with a local sample and checks the embedded assets.
- `npm run check` runs all three. No network is needed after installation.

The samples are deliberately constructed to expose edge cases. Their results are demonstrations, not estimates of real-world improvements.

## Scope and credits

One hub, up to seven volunteers and six shelters, at most one trip per volunteer per batch. Stock is capped at 600 blankets and capacity and individual demand at 100 each. Larger datasets are rejected so an incomplete search can never be labelled optimal. Priority is a strict policy choice. A single Critical blanket can outweigh many Standard ones. Confirm that tradeoff with a coordinator before any real use.

Inspired by the [Blanket Run prompt from WeMakeDevs Winter Hacks](https://www.wemakedevs.org/aws/winter#ideas). OpenAI Codex assisted with the design, implementation, documentation and testing. The app uses React, Lucide, Inter and Manrope. [Third-party licenses](THIRD_PARTY_NOTICES.txt) are included. Development tooling includes TypeScript, Vite, esbuild and Prettier.
