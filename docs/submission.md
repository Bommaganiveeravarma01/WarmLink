# WarmLink | Winter blanket dispatch

A volunteer can reach two shelters before they close. Her teammate can reach only one. Sending her on the shortest trip strands the other shelter. That is the decision WarmLink helps a winter relief coordinator make before the vans leave.

## How it works

The coordinator enters stock at one collection hub, shelter requests and closing times, volunteer capacities and estimated journey times. WarmLink compares a nearest-first plan with an exact search. It prioritizes Critical, High and Standard requests in that order, then balances coverage and minimizes travel time and trip count. A coordinator can inspect a route, see who could replace a volunteer and preview a cancellation, fog delay or earlier closing.

In the fictional Delhi example, five shelters request 140 blankets and the hub has 120. Kabir cancels a 30-blanket trip. Keeping the surviving assignments would put 90 blankets on time. Replanning raises that figure to 115 and covers every Critical and High request. The tradeoff is visible. Civil Lines loses six planned blankets and five stay at the hub.

## Where AWS fits

The [public walkthrough](https://pozztokyq4.execute-api.ap-southeast-2.amazonaws.com/#demo) runs without a login. For shared dispatch, Amazon Cognito signs coordinators in. Amazon API Gateway checks access tokens. AWS Lambda recalculates each reservation and updates Amazon DynamoDB only if the board revision still matches. When two test users claimed the same trip at once, one succeeded and the other received a conflict. Inventory dropped once. AWS CloudFormation defines the deployment and a private Amazon S3 bucket stores release packages.

## Scope and credits

WarmLink models one hub, six shelters at most and up to seven volunteers with one trip each. Locations, travel times and requests are simulated. The totals describe plans. A coordinator records deliveries separately.

The [Winter Hacks Blanket Run idea](https://www.wemakedevs.org/aws/winter#ideas) inspired the project. OpenAI Codex assisted with design, implementation, testing and documentation. A deterministic TypeScript solver makes the allocation decisions. The [README](../README.md) lists the libraries and verification steps.
