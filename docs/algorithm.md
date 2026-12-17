# How the allocation engine makes a decision

## Why the nearest driver can be the wrong choice

Both shelters need ten blankets. Each volunteer can carry ten. Both close in 20 minutes.

| Driver | North | Lake |
| --- | ---: | ---: |
| Asha | 8 min | 18 min |
| Kabir | 12 min | 30 min |

The fastest feasible trip is Asha to North. Once she takes it, Kabir cannot reach Lake. The optimizer notices that Asha is the only driver who can cover Lake. Giving North to Kabir costs four extra minutes on that leg and doubles the on-time quantity from 10 to 20.

Check the boundary by adding two minutes of fog. Asha reaches Lake at exactly 20 minutes, so the trip is still valid. With three minutes of fog, no one reaches Lake on time. A plan should admit that shortage.

## What “best” means here

Only available drivers qualify. Travel time includes pickup and a common fog delay. Each driver can make one trip to a single shelter, or stay idle. Several drivers may serve one shelter. Loads must be positive whole blankets. Total loads cannot exceed inventory, shelter requests or vehicle capacities.

Compare feasible plans in the following order. Stop at the first difference.

1. More Critical blankets.
2. More High blankets.
3. More Standard blankets.
4. Lower imbalance in fill rates.
5. Fewer total driver minutes, counting a trip once regardless of load.
6. Fewer trips.

Exact ties retain the first solution in deterministic traversal order. Reordering the inputs can change equally good assignments. Driver minutes add the journey times of simultaneous trips. They do not measure elapsed time until the last arrival.

**Policy decision for review.** A driver can deliver either one Critical blanket or ten Standard blankets. This version chooses the one Critical blanket. That is a choice about relief priorities, separate from the mathematical correctness of the implementation. A field coordinator should decide whether to put a ceiling on this tradeoff. The model does not infer need or urgency from personal information.

## Search and fairness

An ordinary blanket flow network could send a fraction of the same driver's capacity in different directions. This version assigns whole destinations first. It uses an exact branch-and-bound search, then solves a smaller integer loading problem for every surviving assignment.

1. Remove late and unavailable travel options. Try eligible destinations in priority and time order, then the idle option.
2. Bound the best possible remaining coverage. Temporarily let each remaining driver contribute full capacity to every reachable shelter. This overstates what is feasible, so a branch already losing on priority totals cannot recover. Skip a destination if its assigned capacity already covers its full demand or all stock.
3. For a complete set of destinations, cap each shelter by its demand and assigned capacity. Fill each priority tier before the next. If a tier runs short, split the available units using the smallest increase in imbalance.
4. Compare candidate plans in the order above. Reconstruct loads on the winning routes in input order. Any trip with zero load would be dominated by the identical plan leaving that driver idle, since all travel times are positive.

For demand **d** and delivered quantity **q**, the imbalance penalty is **(d − q)² / d**. Summing this penalizes unequal fill percentages, weighted by demand. Once tier totals are fixed, minimizing this sum is equivalent to minimizing **Σ q² / d**. The next unit in position **k** costs **(2k − 1) / d**. Each shelter's costs increase, so taking the lowest eligible marginal costs is optimal for a fixed assignment. The implementation scales fractions by the least common multiple of demands. With six demands at most 100, even the sum of scaled penalties stays within JavaScript's safe integer range.

In the Delhi sample, 105 blankets cover all Critical and High requests. That leaves 15 for two Standard requests of 20 and 15. Their ideal proportional shares are about 8.57 and 6.43. The winning integer split is 9 and 6.

## Evidence and limits

| Simulated case | Nearest-first on time | WarmLink on time | What to inspect |
| --- | ---: | ---: | --- |
| Delhi winter drive | 100 | 120 | Critical coverage rises from 0 to 40. Driver minutes rise from 68 to 88. |
| Last two deliveries | 10 | 20 | Reserving Asha for Lake allows both deliveries. |
| Last two deliveries, +3 min | 10 | 10 | Earliest arrival at Lake is one minute late. |
| Heavy fog | 45 | 45 | Both Critical deadlines are infeasible. The tool flags them. |

The independent checker directly enumerates every allowed load, destination and idle choice for 1,000 seeded cases with up to four drivers and four shelters. It evaluates unmet demand squared over requested quantity using the original formula. It shares neither the search code nor marginal cost logic with the optimizer. The tests also check stock conservation, deadlines, unique drivers, output totals and fixed hand-calculated answers. A separate full-size case checks balanced loads. These checks provide evidence within the model, not operational validation.

For **D** drivers and **S** shelters the search has at most **(S + 1)^D** leaves, including idle choices. The current cap gives at most 823,543 leaves. At each leaf, scanning the precomputed marginal costs takes at most 600 steps. This is intentionally a small-batch solver. Increasing the limits requires a revised solver and numerical bounds.

## Questions to practise

- Why does allowing a driver to split between two shelters invalidate this model?
- Why does missing a deadline by a minute remove a trip altogether? What changes if late deliveries can be accepted?
- How can a larger number of driver minutes still be the better plan?
- Why can a correct optimizer still make a poor real-world recommendation if its travel-time inputs are wrong?
