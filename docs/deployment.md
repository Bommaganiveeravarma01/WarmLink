# WarmLink on AWS

**AWS deployment · Sydney · ap-southeast-2**

[Public guided demo](https://pozztokyq4.execute-api.ap-southeast-2.amazonaws.com/#demo) · [Rehearsal notes](demo.md) · [Audit results](audit.md)

The audited release modified the application function and its API integration in place. The existing table, pool, bucket and permissions stayed in place. The updated stack reached UPDATE_COMPLETE. The uploaded ZIP and Lambda code had the same SHA-256 digest.

The hackathon stack is `warmlink-winter`. The first deployment used Sydney because the account denied access to Mumbai. The public site serves a self-contained React planner. Only the Cloud tab needs an application account. Use fictional names and requests.

## Open the app

Use the URL from the existing deployment’s `Url` output. To retrieve it from an authorized AWS CLI session, set the correct AWS profile and run the following commands.

```sh
export AWS_REGION=ap-southeast-2
export WARMLINK_STACK=warmlink-winter
aws sts get-caller-identity
aws cloudformation describe-stacks --stack-name "$WARMLINK_STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='Url'].OutputValue | [0]" --output text
```

1. Choose **Last two deliveries** and **Compare**. The optimized plan covers both shelters. The nearest-first baseline misses Lake.
2. Open **Cloud → Sign in with Cognito → Sign up**. Create a separate application login with an email you can verify. The password policy requires at least 12 characters including upper and lowercase letters, a number and a symbol. Keep your AWS console credentials private.
3. Choose **Create board** and confirm. With an existing board open, use **New board** instead. Future changes in Dispatch stay local.
4. On another signed-in device, open **Cloud → Join board** or **Boards**. Enter the private key from **Share**. Keep this key and any sign-in screens out of the demo recording.
5. Open the same reservation on both devices before confirming either one. Confirm on both. One coordinator should see a refreshed board and a conflict notice. The inventory should show 10 available and 10 reserved. Record the delivery to move those 10 from reserved to delivered.

**One board represents one stockpile.** Different boards start independent inventories. Every signed-in holder of a board key can change any trip. Keys persist in local browser storage after sign-out. Use a private window on shared devices. The access session lasts an hour. Boards expire after 14 days without a successful update. Create a fresh board with a fresh key each time. Reusing a key through a custom API client after expiration can reset the revision counter.

## Build and deploy from source

Start in the project directory with Node.js 22.18 or later, npm, Bash, zip, unzip, shasum, cfn-lint, CloudFormation Guard (cfn-guard) and a recent AWS CLI v2 with CloudFormation `describe-events`. Verify the selected account before provisioning. The template creates a Lambda execution role and uses `CAPABILITY_IAM`. Permissions are required to provision the services in [the template](../infra/warmlink.yaml). Store credentials outside this project.

```sh
npm ci
npm run audit
npm run cloud:build
unzip -l build/cloud.zip
cfn-lint -t infra/warmlink.yaml -r ap-southeast-2
cfn-guard validate -r infra/warmlink.guard -d infra/warmlink.yaml --show-summary all
```

The ZIP contains only `app.js` and `WarmLink.html`. The standalone planner in `dist/WarmLink.html` has cloud access disabled. The hosted version receives its public login configuration from Lambda.

1. Select a new value for `WARMLINK_STACK` if you are creating a separate installation. Leave the value unchanged to update your existing installation.
2. Run `npm run cloud:preview`. The script targets Sydney, validates the template and creates a CloudFormation change set. It prints the planned actions, replacement indicators and AWS validation findings. Review the account, tags and changes. Stop if the change set failed or contains unexpected modifications.
3. To deploy, run the two commands printed by the preview in the same AWS profile. The first executes that specific change set. The second waits for completion.
4. **For a new installation only**, repeat steps 2 and 3 once. The initial pass creates the private bucket, table, identity service, API, logging and role. The release pass uploads a SHA-256 named ZIP to the private bucket and adds the runtime and routes. An existing installation takes just the release pass. Never supply an empty Release parameter on a running app. It removes the conditional runtime resources.
5. Retrieve the URL and run the live check below. CloudFormation keeps the previous release key in deployment history. A known-good ZIP can be redeployed using its recorded key and the corresponding template.

The preview uploads a release to S3 on updates. It leaves execution to the operator. A pending initial change set can leave a stack in REVIEW_IN_PROGRESS. Inspect the pending change set in CloudFormation before retrying. For provisioning failures inspect stack events and identify the first failed resource before making any changes.

## Verification

```sh
npm run cloud:verify
```

This live test requires IAM access to describe the tagged stack and manage synthetic users in its Cognito pool. It creates two random accounts under example.invalid with email delivery suppressed, signs in through Cognito’s administrative authentication API and removes those accounts in a cleanup block. It leaves two synthetic boards subject to normal expiry. It never needs your personal app password. If a run is interrupted, review the pool for leftover test accounts before repeating.

| Check | Observed on the Sydney deployment |
| --- | --- |
| Infrastructure | cfn-lint 1.64.0 passed. Guard 3.4.0 passed all three project rules. The audit change set returned no validation errors and no replacements. |
| Release | Stack UPDATE_COMPLETE. Lambda Active and Successful. The AWS code digest matched the uploaded ZIP. |
| Public access | Hosted planner loaded in a browser with 120 of 140 Delhi blankets allocated. The Cloud tab reached the Cognito sign-in and registration options. |
| API access | Both anonymous POSTs returned 401. A Cognito ID token was rejected. Valid access tokens worked. |
| Planner | Signed-in API returned 20 planned blankets against 10 with nearest-first for Last two deliveries. |
| Shared state | Two distinct signed-in users raced for the same volunteer. One request returned 200 and one 409. A forged 600-blanket quantity was ignored. Retrying the winner retained one 10-blanket claim. A different board key returned no board. |
| Inventory | Releasing restored all 20. A second reservation and delivery left 10 available and 10 delivered at revision 5. Cancelling the completed trip returned 409. Both test accounts were removed. |
| Estimated travel time | On a second board, a trip reserved at 18 minutes took a two-minute fog increase. The second coordinator marked it delivered at a planned 20 minutes. After another three minutes of fog, the saved estimate still read 20. |
| Browser interaction | A separate local test with a simulated OAuth provider and in-memory store checked the return from sign-in, board creation, reload, release, rebooking, delivery and sign-out. A missing board lost its reservation controls and an HTTP 401 returned the coordinator to sign-in. Real email delivery and the hosted browser callback after password entry were outside this test. |
| Disruptions on AWS | Concurrent requests for the same fog increment produced one three-minute change. Reusing the ID with different inputs returned 409. A five-minute earlier closing admitted an arrival exactly at closing and rejected a further delay while held. Only after release could the volunteer be withdrawn. At revision 10, the delivered 10 remained recorded and 10 were available. |
| Guided demo | The public desktop walkthrough displayed 10 → 20 on the two-driver puzzle and 90 → 115 after a cancellation in Delhi. Page width checks on the hosted Dispatch screen passed at 320, 375, 768, 900, 976 and 1,024 pixels. |
| Day 3 browser checks | Tested the preview, all three event types, changed routes, map cycling, volunteer explanations and Undo. With a simulated account and in-memory board, a conflicting fog update was blocked. A separate cancellation preserved 40 held blankets after reload. |
| Local checks | 58 tests passed, including 4 browser state tests, 17 cloud tests, 8 disruption tests and 6 explanation tests. A separate deadline calculation checked the surviving trips for 6,945 changes. All 10,003 independent solver comparisons and 164 handler checks passed. The CSV audit covered 253 cases. The mutation suite detected all nine planted defects. An additional 8,000 generated batches exercised 21,308 disruptions and 8,339 volunteer comparisons. |

These checks cover the hackathon demo. They do not validate real-world driving times, sustained load, data recovery or production security. The project rules check selected configuration properties. The stack creates no dedicated CloudTrail trail.

## Cost and cleanup

The public URL and account registration remain active. Requests, compute, authentication, logs and stored data can incur charges. The HTTP stage sets a rate of 5 requests per second and a burst of 15. These limits do not cap spending. Check usage in the AWS Billing console. The stack creates no budget alarm.

After judging, decide whether to keep the deployment. If retiring it, first record the physical IDs of the board table, Cognito pool and private release bucket from the Resources tab. Export anything you need to keep. Deleting the stack takes the app offline and removes its log group. The template retains those three data resources. Review retained resources, including every S3 object version, separately before any permanent deletion. The 14-day board expiry leaves user accounts and current release objects intact.
