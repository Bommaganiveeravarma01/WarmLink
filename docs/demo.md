# WarmLink demo

[Open the four-step walkthrough](https://pozztokyq4.execute-api.ap-southeast-2.amazonaws.com/#demo). Anyone can try it without an account. The **Demo** button starts the same walkthrough in the offline copy.

## Rehearsal

Open the demo in one tab and the hosted planner in another. In the second tab, choose **Delhi winter drive** in Dispatch. If its name ends in **· edited**, choose the plain sample again or use **Edit inputs → Reset sample → Run optimizer**. Look for 120 / 140 planned and zero fog. Sign in under **Cloud** and create a fresh board with the built-in fictional data. Check for 120 available, zero reserved and zero delivered. Keep sign-in, the private board key, tokens and personal account details off camera. Close any dialogs before recording.

Record just the app window. Show the hosted URL and the signed-in Cloud board. Keep the same short board label visible when you refresh. Use a private test session and keep the Share dialog closed. If you also show the infrastructure, use the [architecture diagram](architecture.md) so personal account details stay out of the recording.

## Suggested narration for about two minutes

| Time | What to show | What to say |
| --- | --- | --- |
| 0–15 s | Demo, step 1. Point to Lake’s empty marker. | “A winter relief coordinator has twenty blankets. Two shelters each need ten before closing. Asha is eight minutes from North. Sending her there looks sensible, until you see that Kabir needs thirty minutes to reach Lake. Only ten blankets arrive on time.” |
| 15–30 s | Click **Swap the drivers**. Show both routes and the on-time total. | “WarmLink considers both drivers together. Asha can reach Lake in eighteen minutes. Kabir takes North in twelve. Both arrive before closing. The same two volunteers can now cover all twenty blankets.” |
| 30–48 s | Click **Simulate a cancellation**. Point to the dashed route and the previous total. | “Now take our larger Delhi example. Five shelters request 140 blankets. We have 120. Kabir cancels. His thirty-blanket route disappears. If everyone else keeps their assignment, just ninety remain on time.” |
| 48–70 s | Click **Replan the remaining trips**. Point to Karol Bagh and Civil Lines, then the changed trips. | “The solver assigns Arjun and Neha to Karol Bagh. Dev takes Daryaganj. That recovers twenty-five blankets, for 115 of the 120 in stock planned on time. Critical and High requests are covered. Civil Lines loses six, and five stay at the hub. The coordinator sees that tradeoff before accepting.” |
| 70–88 s | Click **Try another disruption**, select **Fog delay**, show the preview and click **Cancel**. | “Back on the original Delhi plan, we can test a delay. Eight extra minutes push Asha one minute past closing at Kashmere Gate. Keeping the surviving routes covers eighty blankets. Replanning gets us to a hundred, but Kashmere Gate still needs help.” |
| 88–112 s | Switch to the prepared Cloud board. Reserve Asha’s trip. Show 80 available and 40 reserved, refresh, then choose **Replan → Fog delay**. Show the protected reservation warning. | “In the shared board, Cognito signs coordinators in. API Gateway sends authenticated requests to Lambda. Lambda recalculates the reservation. DynamoDB accepts the update only if the board revision still matches. Our forty blankets remain reserved, and the team has to resolve the conflict before changing the plan.” |
| 112–125 s | Close the preview. Return to the first tab and show the map. | “The times and locations are simulated. WarmLink makes small winter dispatch decisions explainable and lets a team respond when the original plan breaks.” |

## Questions to expect

**Where did the gain of 25 come from?** The reference is 90 blankets on the trips that still work after Kabir cancels. The revised plan fits 115. The original 120 is a separate reference point.

**Why sacrifice Civil Lines?** Meeting Critical and High demand uses Asha, Riya, Arjun and Neha. That leaves Dev with a single ten-blanket trip for two Standard shelters. The [imbalance penalty](algorithm.md) favors Daryaganj, which needs twenty, over Civil Lines, which needs fifteen. Neha has spare capacity but cannot take a second trip. The policy should be reviewed before operational use.

**How does the system explain a decision?** In Dispatch, apply the Kabir cancellation. Choose **Details** for Neha at Karol Bagh. **Replan without** starts with Neha selected. Switch to Arjun to compare. With just one assigned volunteer the heading reads **If [name] cancels**. The solver removes the chosen volunteer and solves the same problem again. It compares the two results in the same order it uses to choose assignments.

**What does AWS handle?** Lambda serves the application and calculates protected reservations. Cognito supplies the sign-in flow, API Gateway checks tokens and DynamoDB stores each shared board. S3 holds the private release package. The public examples also run offline.

**What are the limits?** WarmLink models one hub, up to six shelters and seven volunteers, one destination per driver and fixed travel estimates. The demo makes no claim about live road conditions or actual deliveries.

**How was AI used?** OpenAI Codex assisted with implementation, testing, design and documentation. The allocation decisions come from a deterministic optimization algorithm.
