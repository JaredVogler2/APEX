# Exercise-science references, scope and confidence

APEX uses research to choose **conservative defaults and honest explanations**, not to make medical
claims. Confidence: **High** = consistent meta-analytic support in relevant populations;
**Moderate** = supported but population/protocol-limited; **Low** = small studies, mixed results or
practice-based convention. Citations were curated from the literature as known to the authors on
2026-11-28; verify primary sources before relying on any specific number.

## Strength estimation
| Topic | How APEX uses it | Sources | Confidence / limits |
| --- | --- | --- | --- |
| e1RM formula | Epley `w·(1+r/30)` with r = reps done + reps left (left capped at 5, together at 12); estimates are labelled and never count as achievements. The reps-only value (sets of 2–8) is kept as a muted line on the lift page and in personal records. | Epley B. *Poundage Chart*, 1985; Brzycki M. JOPERD 1993;64(1):88–90; LeSuer DA et al. J Strength Cond Res 1997;11(4):211–213 | Moderate within ~10 reps; error grows with reps and differs by lift (deadlift often underestimated). |
| RIR / RPE | Optional effort entry (RIR or RPE, never both required). Part of the estimated max: a set stopped short of failure shows more strength than its reps alone. Left blank on a set that went as planned, the planned reserve counts. | Zourdos MC et al. J Strength Cond Res 2016;30(1):267–275; Helms ER et al. Strength Cond J 2016;38(4):42–49; Halperin I et al. Sports Med 2022;52:377–390 | Moderate; prediction error ≈ 1–2 reps, larger far from failure — APEX treats RIR as noisy. |
| One estimated max per lift | The best of the last three workouts within 56 days; the newest alone after missed reps (ADR 0024). | Own check on simulated lifters with a known max (1,863 readings): bias −6.6% and typical error 7.4% for the reps-only value of the newest workout, −3.4% / 5.0% for the reps-only best of twelve weeks, +0.8% / 2.8% for the shared rule. By how effort is logged (480 lifters, weeks 6–24): honest ±1.7% around the truth, one rep overrated +2.7%, left blank ±3.3–4.8% | Moderate: the lifters are simulated, with effort errors taken from the studies above. |
| Autoregulation vs fixed % | Load targets combine recent performance and target RIR with caps on change. | Helms ER et al. Front Physiol 2018;9:247 | Moderate (trained men, short trials). |

## Programming
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| Weekly volume | Hard-set targets per lift/muscle with diminishing returns; avoid sudden spikes. | Schoenfeld BJ et al. J Sports Sci 2017;35(11):1073–1082; Ralston GW et al. Sports Med 2017;47(12):2585–2601 | Moderate; dose–response for strength flatter than for hypertrophy. |
| Sets for a muscle goal | Starts at 12 sets a week for big muscles, 10 for small ones, or 3 more than now, up to 20; the athlete can pick any number. | [Schoenfeld, Ogborn & Krieger 2017](https://pubmed.ncbi.nlm.nih.gov/27433992/): 34 groups from 15 studies, about 0.37% more growth for each extra weekly set; fewer than 5, 5–9 and 10 or more sets showed a trend (P = 0.074) | Moderate for growth (abstract read). The starting numbers are product defaults. |
| Frequency | Bench emphasis via 2–3 exposures/week; squat/deadlift balanced 1–2×. | Grgic J et al. Sports Med 2018;48(5):1207–1220; Schoenfeld BJ et al. J Sports Sci 2019;37(11):1286–1295 | Moderate; frequency mostly a way to distribute volume. |
| Rest intervals | By how hard the set was. Main lifts: 4–5 min after heavy triples, 3¼–4 min after other hard sets, 3 min after sets with three or more reps in reserve and in the first year. Second lifts 2½–4 min, accessories 60–120 s. Never shortened to fit the time. | 1 against 3 min: 3 min gave more strength ([Schoenfeld et al. 2016](https://pubmed.ncbi.nlm.nih.gov/26605807/)). 2 against 5 min: the same gains in 13 trained men over two 3-month blocks ([Ahtiainen et al. 2005](https://pubmed.ncbi.nlm.nih.gov/16095405/)). 2 against 4 min on the squat: little more from 4 min in 15 trained men ([Willardson & Burkett 2008](https://read.qxmd.com/read/18296968/the-effect-of-different-rest-intervals-between-sets-on-volume-components-and-strength-gains)). Review: more than 2 min for trained lifters, 1–2 min is enough for beginners ([Grgic et al. 2018](https://pubmed.ncbi.nlm.nih.gov/28933024/)) | Moderate (abstracts read, not the full papers). Small trials; the exact minutes are product defaults on the long side of them. |
| Estimated workout time | Warm-up, setup, sets and rests plus 5% spare time (at least a minute), then multiplied by the athlete's own pace: the median of the last eight workouts, at least three, kept between 0.85 and 1.4. | Product rule, tested by simulation (`src/domain/timing/pace.test.ts`, `src/domain/planner/followPlan.test.ts`) | An estimate, never a timer to beat. |
| Time-efficient design | Lower-priority work is trimmed first. Pairing accessories that don't compete (supersets) would save rest at the same volume; APEX doesn't plan them yet. | Iversen VM et al. Sports Med 2021;51(10):2079–2095; Weakley JJS et al. Eur J Appl Physiol 2017;117(9):1877–1889; Robbins DW et al. J Strength Cond Res 2010;24(10):2873–2882 | Moderate. |
| Periodization | Simple, stable block structure; no daily strategy switching. | Williams TD et al. Sports Med 2017;47(10):2083–2100 | Moderate; periodized ≥ non-periodized for strength, models broadly similar. |
| Warm-up | Progressive specific ramp (capped sets) before main lifts. | McCrary JM et al. Br J Sports Med 2015;49(14):935–942 | Low–moderate; ramp structure is convention. |
| Sticking points | Logged as observations only; not proof of a weak muscle. | Kompf J, Arandjelović O. Sports Med 2016;46(6):751–762 | Low for diagnostic use. |
| Planner defaults (stage 07, progression rewritten 2026-12-25) | Templates for 2–6 days: novice linear (3 × 5) and double progression (3 × 6–8), at most 4 days in the first year; intermediate top set + back-offs (heavy 3s / medium 5s, back-offs of 5 that leave one more rep than the top set, so their weight follows from it); advanced daily undulation. RIR 2 for most work, lighter week every 4th week (fewer sets, +1 RIR). **Progression follows the log:** the last comparable set (same exercise, standard, planned reps and effort) anchors the next one. To plan → smallest jump; at least one rep easier → bigger step, at most +5%; a little harder → same weight; two or more reps harder, or a miss → about 5% lighter; a little harder two sessions in a row → one step lighter, then build back up (beginners repeat a missed weight once, then go 10% lighter). Effort left blank → two clean sessions before adding weight. Accessories add reps first, then weight; when the next weight is a big jump, the rep range stretches first. Holds add 5 seconds at a time, then weight. A lighter weight always states its reason. First-time loads come from the best of the last three sessions within 8 weeks, counting reps in reserve (Epley, reserve capped at 5, effective reps at 12), rounded down. Unknown lifts get no load. Reps far below the plan → the next weight follows what that set showed. After 14 days away: no increase. After 21 days about 5% lighter, 42 days 10%, 84 days 20%, half a year 30%: once per break, and not again when the weight went well after a rest as long as this one, so a lift trained every few weeks still progresses. Weight limits and holds count for every planned set. One-sided work follows each side's own log. | RIR-based autoregulation: Helms ER et al. Strength Cond J 2016;38(4):42–49; Zourdos MC et al. J Strength Cond Res 2016;30(1):267–275. Breaks: strength is largely held for about 3 weeks and falls faster after that, 14.5% on average over about 7 weeks without training ([McMaster et al. 2013](https://link.springer.com/doi/10.1007/s40279-013-0031-3), elite rugby and football players); the loss grows with the length of the break and above age 65 ([Bosquet et al. 2013](https://pubmed.ncbi.nlm.nih.gov/23347054/)). Abstracts read | Step sizes, streaks, day limits and the exact break percentages are practice-based product defaults, tested by simulation (`src/domain/planner/followPlan.test.ts`), not individual prescriptions. |

## Tendon and connective tissue (stage 05)
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| Tendon adaptation to load | Healthy tendons adapt to sustained, relatively high loads and long contraction durations over weeks–months; slower than muscle. Used to justify consistent, progressive exposure — not a tendon-force model. | Bohm S, Mersmann F, Arampatzis A. Sports Med Open 2015;1:7; Lazarczuk SL et al. Sports Med 2022;52(10):2405–2429; Magnusson SP, Kjaer M. J Physiol 2019;597(5):1283–1298 | Moderate for lower limb (Achilles/patellar); **upper-limb evidence is sparse** — labelled in UI. |
| Weekly tendon work | One targeted exercise a week for each competition lift, at least two days apart, carried over to the next workout when time runs out. | Product default, on top of the competition lifts, which load the same tendons on other days | Low for "once a week": no trial of this set-up was found. The app calls it a starting point. |
| Two tendon days a week | Only for a tendon goal, and only where it doesn't push out another lift's tendon work. | Product default; tendons adapt over weeks to months (above) | Low for "twice a week"; offered as a choice, not a recommendation for everyone. |
| Heavy slow resistance (HSR) | Slow-tempo options (e.g. 3 s up / 3 s down) in the catalog. | Kongsgaard M et al. Scand J Med Sci Sports 2009;19(6):790–802; Beyer R et al. Am J Sports Med 2015;43(7):1704–1711 | Moderate in **tendinopathy** populations; APEX does not prescribe rehab. |
| Eccentrics | Available, not presented as uniquely superior. | Alfredson H et al. Am J Sports Med 1998;26(3):360–366; Beyer 2015; Malliaras P et al. Sports Med 2013;43(4):267–286 | Moderate; comparable outcomes to HSR in trials. |
| Isometrics | Sub-maximal holds (no maximal isometrics by default); pain-relief effects **not** claimed. | Rio E et al. Br J Sports Med 2015;49(19):1277–1283 (n = 6); Holden S et al. J Sci Med Sport 2020;23(3):208–214 (no superior analgesia) | Low for analgesia; mixed. |
| Hamstring/adductor programmes | Nordic and Copenhagen variants offered as optional conditioning; **no injury-prevention promise**. | van Dyk N et al. Br J Sports Med 2019;53(21):1362–1370; Harøy J et al. Br J Sports Med 2019;53(3):150–157 | Moderate in field-sport athletes only. |
| Exposure change signal | Rolling last-7-days vs the mean of the four prior 7-day windows; ≥ 1.5× (and ≥ 3 units) reads "sharp increase", ≤ 0.5× reads "lower than usual", ≥ 14 days without exposure reads "gap". Descriptive only — not an injury-risk ratio. | Product rule; acute:chronic workload ratios have well-documented statistical problems (Impellizzeri FM et al. Int J Sports Physiol Perform 2020;15(6):907–913), so no risk is implied | Low; labels are neutral and never prescribe more load. |
| Which exercises load a tendon | Every exercise names a tendon for each main muscle that has one, so pain there rules it out. Sumo deadlifts count as moderate patellar-tendon load: the quads worked harder in them than in conventional deadlifts in 13 college football players at 12RM. | [Escamilla et al. 2002](https://pubmed.ncbi.nlm.nih.gov/11932579/) (abstract read); a [2025 paper](https://pmc.ncbi.nlm.nih.gov/articles/PMC12148905) notes a later study that found no difference | Low; the levels are product rules on the careful side. |
| Symptom monitoring | Next-day check-ins; increasing or sharp pain blocks progression of affected work and prompts clinician review. Thresholds are conservative product rules, not a clinical protocol. | Silbernagel KG et al. Am J Sports Med 2007;35(6):897–906 (pain-monitoring model in Achilles rehab — context only) | Low as a general rule; APEX never prescribes rehab or return-to-sport timelines. |

## Analytics methods
| Topic | Use | Sources |
| --- | --- | --- |
| Robust trend | Theil–Sen slope with rank-based confidence interval over the estimates (reps left counted) of the last 84 days; at least 4 workouts over 21 days before a trend shows. Counting only the reps done made the weekly trend 0.35% of the max a week too steep on simulated lifters, because effort rises through a block. Counting the reps left: 0.14%, and none when effort is logged honestly. | Theil H. 1950; Sen PK. JASA 1968;63(324):1379–1389 |
| Body-mass trend | Time-aware exponential smoothing (irregular intervals). | Walker J. *The Hacker's Diet*, 1991 (exponentially smoothed moving average) |
| DOTS | Optional; requires body mass and the user's chosen coefficient set; formula and categories shown. | DOTS formula (2019) as implemented in open powerlifting tooling; coefficients verified by unit tests against published reference values. |

## Goals, usual gains and forecasts
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| Usual gains by level | The gain in a year that a quarter, half, three quarters and nine in ten lifters stay under, for the total and each lift, at eight levels from 175 to 525 Dots. The total of the middle lifter rises 21% from 175 Dots, 15% from 225, 11% from 275, 8% from 325, 6% from 375 and 4% from 425. The athlete's level comes from the estimated total, body weight and reference category, or from the experience they gave. | Own summary of [OpenPowerlifting](https://www.openpowerlifting.org) (file of 2026-12-19): raw, drug-tested, all three lifts completed, age 18–49 or not given; two meets 270–460 days apart scaled to a year; each lifter once per level; 122,617 pairs | Moderate. Only people who competed again are in it, and they peaked for the day, so usual gains are a little lower. |
| Progress slows | Gains grow with time to the power 0.52, about its square root; steady within the first 13 weeks. | Same meets: the same exponent for every lift, level and percentile between three months and five years | Moderate as an average; one athlete's path is less smooth. |
| Forecast | The athlete's own trend and the usual gain are averaged, each weighted by how exact it is. Odds include how unsure today's estimate is, and that nobody keeps the same pace forever. "On pace" from 50%, "a stretch" from 20%, "behind pace" below. No date beyond three years. | Own check on 480 simulated lifters with a known gain. The range meant to hold 60% of outcomes held 58–67% when effort was logged honestly, 47–62% when it was overrated and 49–58% when it was left blank. Half a year ahead the forecast was typically off by 4–6.5% of today's max, against 8.1–8.3% with the usual gain alone; with blank effort 10–11% against 10–12% | Moderate with logged effort, low without. The app calls it a forecast and never a promise, and widens the range for typed-in or old numbers. |
| Share of the total | A lift goal that is unusually large next to a total goal is pointed out, with the share 9 in 10 lifters stay under. | The three lifts against each other (below) | A hint, not a limit. |

## Plateau diagnostics (stage 06)
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| Has a lift stalled? | Odds that the lift gained at least half the usual pace of its level (0.39%, 0.25% and 0.13% a week for the first year, intermediate and advanced) over the last four weeks. Comparable workouts only, from 4 workouts over 3 weeks. The log is held against possible stories: one pace all along, or a change of pace some weeks ago, each weighted by how common it is at that level. Workouts are assumed to scatter by 3% until the log shows how much they do; an odd day counts, but only up to 2.5 times the usual distance. "May have stopped" from 50%, stalled from 60%, sure from 80% with effort logged; "progressing" from 70%; between them "not clear yet". Two weeks of much less work read as a lighter period and are never judged. The lift is judged on the day it was last trained, so rest days change nothing; after four weeks without it, it isn't judged at all (ADR 0031). | How much one workout can tell: a meta-analysis of test–retest 1RM found a median variation of 4.2% between days ([Grgic et al. 2020](https://pubmed.ncbi.nlm.nih.gov/32681399/), 32 studies, abstract read), and people misjudge the reps they have left by about one ([Halperin et al. 2022](https://pubmed.ncbi.nlm.nih.gov/34542869/), 12 studies, abstract read). Usual pace: the usual gains above | Own check on 768 simulated lifts that the rule was not tuned on, below. Moderate with effort logged, low without. |
| Several lifts at once | What lifts share, such as sleep, food or tiredness, stops them together. So the odds that *none* of them gained are worked out from all logs at once; beforehand, a shared stop counts as likely as one lift's own. | Product rule. On 72 simulated athletes whose three lifts had all stalled, all logging effort, it said so for 18% and named one of the three for another 54%. It was wrong for 1 of 72 who gained, none of 144 with one stalled lift, and 2 of 72 with a falling one | Low: when it says so it is usually right, but it misses most of them. |
| A lift that goes down | Only what changed counts as a cause: fewer hard sets or days than before, or easier ones. Without that, less work comes first and more work isn't offered. | Common coaching practice: a drop under unchanged work is more often tiredness than too little work | Low; the change gets a review like any other. |
| What comes first | Pain → missed workouts → workouts too short for the lifts → lifts stalling together → one lift stalling → a lift or muscle behind → gaps in muscles and sides → missing information. | Common coaching practice; no study ranks these against each other | A product decision, shown to the athlete as such (ADR 0021). |
| Hypotheses | Stimulus, fatigue, execution/logging, specificity, recovery, equipment, technique, muscle/connective-tissue limit — each with evidence for and against, missing data and a safe check. Transparent weighted tallies, not probabilities. | Practice-based; sticking-region biomechanics debated | Low–moderate; never a diagnosis or causal claim from correlation. |
| Interventions | Ranked by hypothesis plausibility × specificity, evidence quality, fatigue and time cost, past rejections; one reversible change at a time; no load progression or added fatigue under symptoms/restrictions. | Volume dose–response (Schoenfeld 2017); specificity of heavy practice is common coaching practice | Each change carries a test and a review date; the athlete decides. |

### How often the stall check is right
Checked on 256 simulated athletes (768 lifts) whose true strength is known on every day, asked every week.
Days differ by 3% and reps left are misjudged by 0.7. None of them were used to tune the rule.

| It said: didn't gain over the last four weeks | 0–9% | 10s | 20s | 30s | 40s | 50s | 60s | 70s | 80s | 90s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| It really didn't | 9% | 14% | 23% | 30% | 43% | 51% | 59% | 72% | 87% | 96% |

| What the lift really did | Progressing | Not clear yet | Stalled | Going down |
| --- | --- | --- | --- | --- |
| gained steadily | 67% | 21% | 10% | 2% |
| flat for 5–7 weeks | 35% | 29% | 26% | 10% |
| flat for 8–10 weeks | 21% | 27% | 36% | 16% |
| flat for 11–14 weeks | 15% | 29% | 39% | 18% |
| fell for 5–7 weeks | 7% | 10% | 28% | 56% |
| fell for 8–10 weeks | 0% | 3% | 12% | 85% |

- **How sure it was:** a stall it called "clear" was one 85% of the time, "likely" 60%, "possible" 52%. A
  falling lift: 95%, 76%, 33%. The old rule's "high confidence" stalls were right 75% of the time.
- **By level:** stalls of 8 weeks or more are named, as stalled or as going down, in 77% of beginners, 53% of
  intermediate and 33% of advanced lifters. The slower a lifter gains, the longer a stall looks like a normal
  month. About one in eight lifts that gain is called stalled or falling.
- **Without logged effort** 45% of the stalls of 11–14 weeks are named, against 57% with it, and only 28% of
  those of 8–10 weeks, against 52%.
- **Rest days:** on 1,440 simulated logs, nine days without a workout changed no verdict and no odds. Before, 12%
  of the verdicts changed within six days. On the tenth day 3% change, because a whole week without the lift
  reads as a lighter period.
- One workout's estimated max misses the true max by 3.4% in this simulation (0.7% with identical days). After
  nine flat weeks the trend is known to about ±0.36% a week, and an intermediate lifter gains 0.25%. That
  is a limit of the log, for any rule.

### How often the first finding is right
320 simulated athletes with one known problem each, on four plans and with four ways of logging effort, after 10
to 17 weeks (`EVAL_REPEATS=2 npm run eval:coach`, the athletes that no rule was tuned on). Days differ by 3%.
"Right" means that the *first* finding names the problem. Each line rests on 32 athletes, the first on 24 and
"effort never logged" on 8, so a line can be off by 15 points or more. The last one is what counts.

| Problem | Right | Asks for effort first | Says it isn't clear yet |
| --- | --- | --- | --- |
| None: every lift goes up | 83% | – | – |
| Every second workout missed | 100% | – | – |
| Elbow pain | 100% | – | – |
| Effort never logged | 100% | – | – |
| Workouts too short for the squat | 97% | – | – |
| The bench press was always far behind | 88% | – | – |
| The squat falls for 5 weeks | 66% | 19% | 6% |
| The left arm is a quarter weaker | 59% | 3% | – |
| The deadlift stopped 7 to 12 weeks ago | 31% | 19% | 25% |
| The bench press stopped 7 to 12 weeks ago | 25% | 9% | 28% |
| All lifts stopped 7 to 12 weeks ago | 9% | 19% | 56% |
| **All** | **66%** (61–71%) | 7% | 12% |

- **Lifts that stopped, on more athletes:** with 72 for each problem, all logging effort, the first finding named the
  bench press in 36%, the deadlift in 39% and the falling squat in 68%.
- With days that don't differ at all it is right 79% of the time, and 70% with days that differ by 1.5%, so the
  log's scatter costs the most. That is why a stall is the hardest to see, and why "not clear yet" is an answer.
- **How sure it was:** "clear" was right 96% of the time, "likely" 76%, "possible" 56%.
- The left arm is missed on the three-day APEX plan, which has no one-armed exercise (0 of 8, against 19 of 24 on
  the other plans). Strength balance offers to add one.
- **What a second opinion could add:** very little here. An AI picks from the same list. On the 288 athletes it
  would be asked about, the best pick there was is right 67% of the time, and APEX's own answer 63%. What APEX
  misses isn't in the log yet, so an AI can explain and weigh, but hardly be more often right.
- Real athletes have several problems at once and messier logs. These numbers compare versions of APEX with each
  other; they don't promise how often it is right about a person.

### Did the last four weeks go as expected?
The weekly review makes the goals' forecast again from the log as it stood 28 days ago and compares it with
today's estimated max. On 5,760 checks of 1,440 simulated 24-week logs the range meant for 8 in 10 held 86%
(honest effort 84%, overrated 81%, blank 93%), and it missed as often above as below. The middle of the range
was off by 3% on average. Lifters who gain slowly are off by a little less (2.7%), beginners by more (3.8%).

## Muscle balance (body heat map)
| Topic | Use | Sources | Confidence / limits |
| --- | --- | --- | --- |
| Weekly volume ranges | Typical ranges per region: major 8–22, minor 4–16 weekly sets (primary 1, secondary 0.5); < 4 / < 2 reads "very low — possible weak spot"; above range reads "check recovery". Wide on purpose. | Schoenfeld BJ, Ogborn D, Krieger JW. J Sports Sci 2017;35(11):1073–1082 (graded dose–response for hypertrophy) | Moderate for hypertrophy; ranges are product rules, not individual prescriptions. |
| Balance ratios | Pulling < 60% of pressing, rear delts < 35% of front delts, hamstrings < 50% of quads flag the lagging side. | Common coaching practice | Low; shown as "check", never as injury risk. |
| Evening out a week | Extra optional work goes to muscles below the low end of their range, judged on a normal week of the plan. Early weekly sets count more than later ones; helper muscles count half (ADR 0019). | Product rules on top of the volume ranges above | Low; a way to choose between accessories, not a dose recommendation. |
| Left against right | One-sided exercises are compared workout by workout. "Worth watching" from 10% and "clear gap" from 15%, after three workouts with both sides and the same side behind in three of four. | [Parkinson et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8488821/) found little support for fixed 10–15% thresholds; a [review by Bettariga et al.](https://repository.mdx.ac.uk/download/d8cabf76f45e5e2ece205be1a1afcc7c0a1a11b39887f5d2130f1ae2a49d3794/1207048/Asymmetry%20SR_MA%20%28SCJ%20accepted%29.pdf) (abstract read) reports that one-sided and two-sided strength training can both reduce differences | Low; the line is a rule of thumb, and the UI says a gap doesn't predict injury. |
| The three lifts against each other | Typical share of the total: what 8 in 10 lifters fall between (men: squat 32–38%, bench 21–27%, deadlift 38–45%; women: 33–40%, 17–23%, 40–48%). Sex is the only split: body weight and level change bench ÷ squat very little. | Own summary of public results from [OpenPowerlifting](https://www.openpowerlifting.org), file of 2026-12-19: raw, drug-tested, all three lifts completed, age 18–49 or not given, each lifter's best meet by Dots; 205,392 men, 100,254 women | Moderate as a description of lifters who compete; low as a cause of anything. |
| Supporting lifts against the main lifts | Close-grip bench 90–100% and front squat 70–90%: from small studies. Overhead press 55–72%, row 65–95%, incline 75–92% and paused bench 88–98% of bench; paused squat 82–95% of squat; Romanian 65–85%, paused 80–93% and deficit 85–97% of deadlift: coaching convention. | [Lockie et al. 2017](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5968970/): close-grip ÷ usual grip 0.95 in 27 trained adults, and 0.93–0.97 between grips in the powerlifters it cites. [2021 study of 10 bodybuilders](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7831128/): front ÷ back squat 0.82 (full depth) and 0.74 (parallel). No study found for the rest | Low. A lead to test: the UI names the basis, asks for two workouts, and says "usually points to". |
| Test sets | One set of 5 with about 2 reps left, at most one a week, to estimate a lift that isn't in the log. | Product rule; same estimate as every other set of 5 | Low to moderate; a tired or first-time test reads low, so a low one is repeated. |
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
