# Finger tapping OFF vs ON levodopa: published effect sizes (for the synthetic demo patient)

Scheduled research, 2026-12-12 04:30 EST. Topic (b).

## What the literature says
- **Largest dataset (Lange et al. 2025, npj Parkinson's Dis; 154 PD, 680 finger-tapping videos, markerless video, ON = 60 min after 1.5x morning dose):** speed +16.1% (95% CI 12.3-19.9), opening speed +17.2%, closing speed +13.2%, **frequency +12.9%** (9.8-16.0), all p < 1e-11. **Mean amplitude only +4.0%** (0.4-7.6, p = 0.028, not significant after Bonferroni). Rhythm improves: SD of cycle duration -25.6%, CV of cycle duration -10.2%, CV of speed -8.6%. **Decrement barely moves:** velocity decay -5.0% (significant), amplitude decay -3.2% and frequency decay -2.4% (not significant). Authors: "robust improvements emerged in speed-related parameters"; "movement amplitude changes were comparatively modest." [1]
- **Sci Rep 2022 (21 PD paired OFF/ON, data glove):** amplitude rose significantly only at fast tapping speed; tap frequency and interval variability unchanged at comfortable speed. [2]
- **Sequence effect (decrement) is largely levodopa-resistant:** Tinaz et al. 2016 found no medication effect on decrement slope; "the decrement in force was not reversed with dopaminergic treatment" (handgrip, n = 12). [3]
- No source reported Cohen's d for tapping; use the percentages above.

## Gap vs current seed (`backend/app/seed.py`)
The seed's OFF->ON swing is far larger than published averages: rate 2.1->3.5 Hz (+67% vs ~+13%), amplitude 0.62->1.0 (+61% vs ~+4%), decrement 0.014->0.002 per tap (~-86% vs ~-3 to -5%), jitter 0.12->0.05 (-58% vs ~-10 to -26%).

Suggested realistic targets (a strong responder can be ~2x the mean): rate +15-25%, amplitude +5-15%, rhythm CV -15-25%, decrement -5-10%. Pitch upside: the seeded true change is in **amplitude**, the feature levodopa moves least, so "a change dose timing doesn't explain" is consistent with the literature. Changing the seed would need re-running the 49/50 recovery and MDC checks; a decision for the lead, not done here (no code changes from scheduled checks).

## Sources
1. [Lange et al. 2025, Computer vision uncovers three fundamental dimensions of levodopa-responsive motor improvement in PD](https://pmc.ncbi.nlm.nih.gov/articles/PMC12119790/)
2. [Amplitude setting and dopamine response of finger tapping and gait are related in PD, Sci Rep 2022](https://www.nature.com/articles/s41598-022-07994-8)
3. [Tinaz, Pillai, Hallett 2016, Front Neurol (sequence effect and levodopa)](https://pmc.ncbi.nlm.nih.gov/articles/PMC4877367)
4. Not read (fetch failed): [Thijssen et al. 2022, placebo-controlled finger tapping sensitivity to medication, MDCP](https://movementdisorders.onlinelibrary.wiley.com/doi/10.1002/mdc3.13563)
