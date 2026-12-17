# WarmLink architecture

## Running locally

```text
 Scenario / editor
        │
        ▼
 Validated Batch  ──────► local input history (12 snapshots)
        │
        ├──► allocate()      ─► proposed trips + stock balance
        ├──► nearestFirst()  ─► comparison plan
        └──► access()        ─► timing and capacity warnings
                     │
                     ▼
    React planner · map · explanation · CSV
```

The browser calls pure TypeScript functions. The engine has no dependency on React, clocks, network requests or AWS credentials. The same functions also run in a separately built Lambda handler. The map is an original schematic with six fixed marker slots. The time matrix is the source of truth. Moving or renaming a site requires reviewing its travel times. No locations or live traffic are fetched.

The editor works on a private draft. Running validates the draft, computes a proposal, records the inputs locally and updates the map and tables. Changing the plan does not reserve stock. A coordinator must still review the output.

## Local Lambda adapter

Use an on-demand Lambda event handler for the proposed API Gateway trigger. A planning request is one bounded calculation with a JSON response. There is no persistent HTTP server to maintain. An HTTP API with JWT authorization fits the planned protected endpoint and avoids the cost of additional REST API features this prototype does not need. See [AWS HTTP API proxy events](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html) and [API selection](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html).

The build places the handler at `build/lambda/index.mjs`, outside the static site. The handler identifier is `index.handler`. The local smoke test passes a simulated API Gateway payload format 2.0 event directly to the compiled function. The intended route is **POST /plan**. API Gateway owns path routing. The handler checks the HTTP method and payload format. The optional encoding flag must be a boolean. If true, the body must be canonical Base64 containing valid UTF-8 JSON. The core accepts an empty driver or shelter list and returns no trips. The editor requires at least one of each and unique display names. The API distinguishes records by ID.

Example request body for the two-driver puzzle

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

The response body has `plan` and `baseline` objects. Each reports `trips`, `coverage`, `delivered`, `remaining`, `byPriority` in Critical, High, Standard order, total `minutes` and `examined` complete candidates scored by the solver after pruning. The baseline does no search and reports zero. Here the proposed plan sends Asha to Lake and Kabir to North, both with ten. The baseline sends only Asha to North. Invalid input returns 400, a different HTTP method returns 405, and an encoded request body above 64 KiB returns 413. The handler makes no persistent changes.

## Planned AWS integration

```text
 Static React site ─► API Gateway HTTP API with JWT ─► Lambda /plan
        │                                                │
        │                                         shared engine
        └──────────► protected reservation route ─► DynamoDB transaction
```

The cloud resources, authorization, browser-to-API calls and reservation route remain future work. Keep the endpoint protected. Before deployment, restrict origins, configure authentication and throttling, scope permissions by function and avoid logging personal details.

A proposed trip can go stale. A future reservation API should accept a plan revision and idempotency key, recheck the current stock, request and driver, and conditionally reserve them together. A stale plan should trigger a refresh. Replanning should preserve committed trips and use only remaining inventory. Demonstrate this with simultaneous claims and a retried request before claiming multi-user support. See [DynamoDB transactions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html).
