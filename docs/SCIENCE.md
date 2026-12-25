# Exercise-science references, scope and confidence

APEX uses research to choose **conservative defaults and honest explanations**, not to make medical
claims. Confidence: **High** = consistent meta-analytic support in relevant populations;
**Moderate** = supported but population/protocol-limited; **Low** = small studies, mixed results or
practice-based convention. Citations were curated from the literature as known to the authors on
2026-11-28; verify primary sources before relying on any specific number.

## Strength estimation
| Topic | How APEX uses it | Sources | Confidence / limits |
| --- | --- | --- | --- |
| e1RM formulas | Epley `w·(1+r/30)`; Brzycki `w·36/(37−r)`; default rep window 2–8 (configurable ≤ 12); a single is its own load; estimates are labelled and never shown as achievements. | Epley B. *Poundage Chart*, 1985; Brzycki M. JOPERD 1993;64(1):88–90; LeSuer DA et al. J Strength Cond Res 1997;11(4):211–213 | Moderate within ~10 reps; error grows with reps and differs by lift (deadlift often underestimated). |
| RIR / RPE | Optional effort entry (RIR or RPE, never both required); RIR-adjusted e1RM shown separately. | Zourdos MC et al. J Strength Cond Res 2016;30(1):267–275; Helms ER et al. Strength Cond J 2016;38(4):42–49; Halperin I et al. Sports Med 2022;52:377–390 | Moderate; prediction error ≈ 1–2 reps, larger far from failure — APEX treats RIR as noisy. |
| Autoregulation vs fixed % | Load targets combine recent performance and target RIR with caps on change. | Helms ER et al. Front Physiol 2018;9:247 | Moderate (trained men, short trials). |

## Programming
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| Weekly volume | Hard-set targets per lift/muscle with diminishing returns; avoid sudden spikes. | Schoenfeld BJ et al. J Sports Sci 2017;35(11):1073–1082; Ralston GW et al. Sports Med 2017;47(12):2585–2601 | Moderate; dose–response for strength flatter than for hypertrophy. |
| Frequency | Bench emphasis via 2–3 exposures/week; squat/deadlift balanced 1–2×. | Grgic J et al. Sports Med 2018;48(5):1207–1220; Schoenfeld BJ et al. J Sports Sci 2019;37(11):1286–1295 | Moderate; frequency mostly a way to distribute volume. |
| Rest intervals | Main lifts default 3–4 min, secondary 2–3, accessories 60–120 s; never compressed to fit time. | Schoenfeld BJ et al. J Strength Cond Res 2016;30(7):1805–1812; Grgic J et al. Sports Med 2018;48(1):137–151 | Moderate; longer rests favour strength in trained lifters. |
| Time-efficient design | Trim lower-priority work first; supersets only for non-competing accessories. | Iversen VM et al. Sports Med 2021;51(10):2079–2095; Weakley JJS et al. Eur J Appl Physiol 2017;117(9):1877–1889; Robbins DW et al. J Strength Cond Res 2010;24(10):2873–2882 | Moderate. |
| Periodization | Simple, stable block structure; no daily strategy switching. | Williams TD et al. Sports Med 2017;47(10):2083–2100 | Moderate; periodized ≥ non-periodized for strength, models broadly similar. |
| Warm-up | Progressive specific ramp (capped sets) before main lifts. | McCrary JM et al. Br J Sports Med 2015;49(14):935–942 | Low–moderate; ramp structure is convention. |
| Sticking points | Logged as observations only; not proof of a weak muscle. | Kompf J, Arandjelović O. Sports Med 2016;46(6):751–762 | Low for diagnostic use. |
| Planner defaults (stage 07, progression rewritten 2026-12-25) | Templates for 2–6 days: novice linear (3 × 5) and double progression (3 × 6–8), at most 4 days in the first year; intermediate top set + back-offs (heavy 3s / medium 5s, back-offs at 90%); advanced daily undulation. RIR 2 for most work, review week every 4th week (fewer sets, +1 RIR). **Progression follows the log:** the last comparable set (same exercise, standard, planned reps and effort) anchors the next one. To plan → smallest jump; at least one rep easier → bigger step, at most +5%; a little harder → same weight; two or more reps harder, or a miss → about 5% lighter (beginners repeat a missed weight once, then go 10% lighter). Effort left blank → two clean sessions before adding weight. Accessories add reps first, then weight; when the next weight is a big jump, the rep range stretches first. Holds add 5 seconds at a time, then weight. A lighter weight always states its reason. First-time loads come from the best of the last three sessions within 8 weeks, counting reps in reserve (Epley, reserve capped at 5, effective reps at 12), rounded down. Unknown lifts get no load. After 14 days away: no increase; 21 days: about 5% lighter; 42 days: about 10% lighter. | RIR-based autoregulation: Helms ER et al. Strength Cond J 2016;38(4):42–49; Zourdos MC et al. J Strength Cond Res 2016;30(1):267–275. Breaks: strength is largely held for about 3 weeks and falls faster after that (McMaster DT et al. Sports Med 2013;43(5):367–384; Bosquet L et al. Scand J Med Sci Sports 2013;23(3):e140–149) | Step sizes, streaks, day limits and the exact break percentages are practice-based product defaults, tested by simulation (`src/domain/planner/followPlan.test.ts`), not individual prescriptions. |

## Tendon and connective tissue (stage 05)
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| Tendon adaptation to load | Healthy tendons adapt to sustained, relatively high loads and long contraction durations over weeks–months; slower than muscle. Used to justify consistent, progressive exposure — not a tendon-force model. | Bohm S, Mersmann F, Arampatzis A. Sports Med Open 2015;1:7; Lazarczuk SL et al. Sports Med 2022;52(10):2405–2429; Magnusson SP, Kjaer M. J Physiol 2019;597(5):1283–1298 | Moderate for lower limb (Achilles/patellar); **upper-limb evidence is sparse** — labelled in UI. |
| Heavy slow resistance (HSR) | Slow-tempo options (e.g. 3 s up / 3 s down) in the catalog. | Kongsgaard M et al. Scand J Med Sci Sports 2009;19(6):790–802; Beyer R et al. Am J Sports Med 2015;43(7):1704–1711 | Moderate in **tendinopathy** populations; APEX does not prescribe rehab. |
| Eccentrics | Available, not presented as uniquely superior. | Alfredson H et al. Am J Sports Med 1998;26(3):360–366; Beyer 2015; Malliaras P et al. Sports Med 2013;43(4):267–286 | Moderate; comparable outcomes to HSR in trials. |
| Isometrics | Sub-maximal holds (no maximal isometrics by default); pain-relief effects **not** claimed. | Rio E et al. Br J Sports Med 2015;49(19):1277–1283 (n = 6); Holden S et al. J Sci Med Sport 2020;23(3):208–214 (no superior analgesia) | Low for analgesia; mixed. |
| Hamstring/adductor programmes | Nordic and Copenhagen variants offered as optional conditioning; **no injury-prevention promise**. | van Dyk N et al. Br J Sports Med 2019;53(21):1362–1370; Harøy J et al. Br J Sports Med 2019;53(3):150–157 | Moderate in field-sport athletes only. |
| Exposure change signal | Rolling last-7-days vs the mean of the four prior 7-day windows; ≥ 1.5× (and ≥ 3 units) reads "sharp increase", ≤ 0.5× reads "lower than usual", ≥ 14 days without exposure reads "gap". Descriptive only — not an injury-risk ratio. | Product rule; acute:chronic workload ratios have well-documented statistical problems (Impellizzeri FM et al. Int J Sports Physiol Perform 2020;15(6):907–913), so no risk is implied | Low; labels are neutral and never prescribe more load. |
| Symptom monitoring | Next-day check-ins; increasing or sharp pain blocks progression of affected work and prompts clinician review. Thresholds are conservative product rules, not a clinical protocol. | Silbernagel KG et al. Am J Sports Med 2007;35(6):897–906 (pain-monitoring model in Achilles rehab — context only) | Low as a general rule; APEX never prescribes rehab or return-to-sport timelines. |

## Analytics methods
| Topic | Use | Sources |
| --- | --- | --- |
| Robust trend | Theil–Sen slope with rank-based confidence interval; minimum points and span before showing trends; forecasts only as ranges. | Theil H. 1950; Sen PK. JASA 1968;63(324):1379–1389 |
| Body-mass trend | Time-aware exponential smoothing (irregular intervals). | Walker J. *The Hacker's Diet*, 1991 (exponentially smoothed moving average) |
| DOTS | Optional; requires body mass and the user's chosen coefficient set; formula and categories shown. | DOTS formula (2019) as implemented in open powerlifting tooling; coefficients verified by unit tests against published reference values. |

## Plateau diagnostics (stage 06)
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| Plateau status | Comparable sessions only; Theil–Sen slope with rank-based interval; noise = 1.4826 × MAD of residuals; week-to-week bests when training more than once a week; recent 4 weeks vs the 8 before; ≥ 4 sessions over ≥ 3 weeks; potential plateau after ≥ 4 weeks and ≥ 3 sessions without a best beyond noise; regression ≥ 3% with ≥ 2 low weeks; a single low session is reported, never decisive; planned deloads not judged. All thresholds configurable. | Sen PK. JASA 1968;63(324):1379–1389; Rousseeuw PJ, Croux C. JASA 1993;88(424):1273–1283 (MAD scale) | Product heuristics; status words are "potential" by design. |
| Hypotheses | Stimulus, fatigue, execution/logging, specificity, recovery, equipment, technique, muscle/connective-tissue limit — each with evidence for and against, missing data and a safe check. Transparent weighted tallies, not probabilities. | Practice-based; sticking-region biomechanics debated | Low–moderate; never a diagnosis or causal claim from correlation. |
| Interventions | Ranked by hypothesis plausibility × specificity, evidence quality, fatigue and time cost, past rejections; one reversible change at a time; no load progression or added fatigue under symptoms/restrictions. | Volume dose–response (Schoenfeld 2017); specificity of heavy practice is common coaching practice | Each change carries a test and a review date; the athlete decides. |

## Muscle balance (body heat map)
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| Weekly volume ranges | Typical ranges per region: major 8–22, minor 4–16 weekly sets (primary 1, secondary 0.5); < 4 / < 2 reads "very low — possible weak spot"; above range reads "check recovery". Wide on purpose. | Schoenfeld BJ, Ogborn D, Krieger JW. J Sports Sci 2017;35(11):1073–1082 (graded dose–response for hypertrophy) | Moderate for hypertrophy; ranges are product rules, not individual prescriptions. |
| Balance ratios | Pulling < 60% of pressing, rear delts < 35% of front delts, hamstrings < 50% of quads flag the lagging side. | Common coaching practice | Low; shown as "check", never as injury risk. |
| Evening out a week | Extra optional work goes to muscles below the low end of their range, judged on a normal week of the plan. Early weekly sets count more than later ones; helper muscles count half (ADR 0019). | Product rules on top of the volume ranges above | Low; a way to choose between accessories, not a dose recommendation. |
| Left against right | One-sided exercises are compared workout by workout. "Worth watching" from 10% and "clear gap" from 15%, after three workouts with both sides and the same side behind in three of four. | [Parkinson et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8488821/) found little support for fixed 10–15% thresholds; a [review by Bettariga et al.](https://repository.mdx.ac.uk/download/d8cabf76f45e5e2ece205be1a1afcc7c0a1a11b39887f5d2130f1ae2a49d3794/1207048/Asymmetry%20SR_MA%20%28SCJ%20accepted%29.pdf) (abstract read) reports that one-sided and two-sided strength training can both reduce differences | Low; the line is a rule of thumb, and the UI says a gap doesn't predict injury. |
| Sticking points | A dominant noted sticking point (≥ 3 notes, ≥ 50% at one range in 8 weeks) marks associated muscles as a hypothesis. | Coaching practice; biomechanics of sticking regions is debated | Low; explicitly "a hypothesis to test, not a diagnosis". |

## Body composition
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| FFMI | Fat-free mass (kg) ÷ height (m)²; normalized FFMI adds 6.3 × (1.80 − height m), as in the paper's abstract (many calculators use 6.1; ≤ 0.05 difference for typical heights). | Kouri EM, Pope HG Jr, Katz DL, Oliva P. Clin J Sport Med 1995;5(4):223–228 | The ~25 value is the highest seen among non-using men in that one 157-athlete sample — shown as a reference point, never a verdict about anyone's training. |
| Reference medians | Young-adult (18–34 y) median FFMI ≈ 18.9 (men) and 15.4 (women), shown when a reference category is set. | Schutz Y, Kyle UUG, Pichard C. Int J Obes Relat Metab Disord 2002;26(7):953–960 | Swiss Caucasian general population; context only. |
| Tape-measure body fat | U.S. Navy circumference equations (men: waist, neck, height; women: waist, hips, neck, height), inches. | Hodgdon JA, Beckett MB. Prediction of percent body fat for U.S. Navy men / women from body circumferences and height. Naval Health Research Center technical reports, 1984 | Rough estimate; typical error several percentage points. |
| Measurement error | Every derived value inherits body-fat method error (often ±3–5 percentage points ≈ ±1 FFMI); the UI asks users to compare entries from the same method; lean mass is labelled as fat-free mass, not muscle. | General body-composition literature | Labelled in the UI. |

## Explicit non-claims
APEX does not calculate tendon force, health scores or injury/rupture probability; does not
diagnose; does not guarantee injury prevention or results; does not require max testing; and
treats all correlations as exploratory.
