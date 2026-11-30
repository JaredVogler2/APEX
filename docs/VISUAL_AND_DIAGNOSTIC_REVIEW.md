# APEX visual and diagnostic review

The most valuable artwork helps an athlete recognize a movement, check a position, or understand why a training action was suggested. The app now uses the 87 exercise stills across the library, session guides, quick-start lifts, plan focus, and relevant Coach proposals. Plank and push-up have an additional alignment view with a line through the shoulder, hip, and ankle. Its landmarks belong to the illustrated pose. The anatomy atlas continues to identify body regions in the muscle, strength, exposure, and tendon views.

## Screen review

| Surface | What helps now | Next improvement |
| --- | --- | --- |
| Onboarding and Home | The welcome art establishes the identity. The bench illustration gives the goal card a recognizable subject. | Choose Home’s goal illustration from the athlete’s actual lead goal and show the next action alongside the remaining target. Check the welcome presentation at large text sizes and short viewport heights. |
| Train and Plan | Quick-start lift previews reduce reliance on exercise names. The focus card shows the selected movement, review date, and whether today’s plan fits the focus. | Carry the chosen time budget into Plan and show which work the shorter session trims. Use visual comparisons for substitutions and highlight the equipment that changed. |
| Active session and review | A guide opens in place with movement art. The logging controls and rest timer stay within thumb reach. | Put the last set, last rest, and a quick technique observation near the next set. Use art inside the guide and reserve the logging row for fast entry. In review, group edits, personal bests, and follow-up observations by exercise. |
| Exercise library and detail | Thumbnails, illustrated setup, equipment, cues, and shaded anatomy support recognition and form. | Make active filters visible without horizontal scrolling. Add start and finish plates first for movements whose motion is hard to infer from one still. Provide an optional reference image for custom exercises. |
| Progress, Body and Tendon Focus | The body maps show the region and metric. Goal priorities now connect a candidate to each lift’s evidence and the goals it serves. | Add a compact trend table beside charts and retain labels in grayscale. Show dated source sets and expose regions with insufficient evidence. Treat reported symptoms, estimated loading, and exercise performance as separate signals. |
| Coach and Lab | Coach answers put provenance up front, and exercise proposals are easier to recognize. The app keeps proposals reversible until the user acts. | Give the current training decision the first slot. Keep evidence and alternative explanations one tap away. In Lab, show focus adherence, matched before and after evidence, and past reviews together. |
| Settings, data and AI | Text, state labels, and recognizable icons support scan speed and trust. | Use live summaries for unit system, connection, sharing consent, and last backup. Keep decorative imagery out of privacy and destructive workflows. |

Before expanding motion artwork, test one-handed use at 320 CSS pixels, text scaling, light and dark contrast, reduced motion, and recovery after opening a guide offline mid-set. Measure additional precache size for each art set.

## Phone workflow review

The iPhone WebKit walkthrough covered onboarding, Train and Plan, the two-position guides, logging a set and recovering a rest timer after reload, pausing and canceling, review and History, Progress anatomy, Coach evidence, dark theme, and backup restoration into a fresh browser.

The walkthrough found two planning issues. Train now carries the chosen session time into Plan through browser history, and the weight cue uses the same reps-in-reserve target as the set prescription. The workout screen shows **Pause workout** and **Cancel workout** as separate actions. A paused workout can accept a waiting app update and resume with its saved sets.

## How shared weaknesses are ranked

The evidence map represents four types of nodes. A logged observation or benchmark supports a **possible contributor**. The contributor connects to each **lift** for which there is qualifying evidence. Each lift connects to the **unfinished goals** that include it. The connections show what was observed and where it may matter. A plausible contributor can be a muscle group or a skill such as bracing.

1. **Choose the relevant lifts.** The engine takes the lift groups in unfinished lift and total goals. The current rules cover the bench, squat, and deadlift. A goal can link to a subset of a priority’s lifts. A bench-only goal receives the bench evidence path.
2. **Collect repeated technique observations.** The athlete records **Lost my brace** on a lift set. APEX counts qualifying reports from distinct completed workouts for the athlete’s lift standard. Two sessions for a lift within the last 28 days make core bracing a candidate for that lift. Repeated reports on at least two eligible lifts produce the **Multiple signs** label. For example, two bench sessions and two squat sessions with reports can connect bracing to both lifts and the total goal. The bench-only goal receives the bench path.
3. **Check strength benchmarks.** APEX uses completed work sets matched by exercise, setup or machine, side, and reps. It compares the best load from the last 28 days with a saved target or a prior best from 28 to 83 days ago. A curated catalog link must connect the supporting exercise to the goal lift. When both exercises have saved targets, the supporter must trail its target. With historical references, the goal movement must have reached its prior best. The supporter must lag the goal lift by at least 10 percentage points on their respective references. For example, a barbell row at 90% of its prior best and bench at 110% of its prior best gives a 20-point gap. The strength path needs two distinct supporting exercises across at least two goal lifts for **Multiple signs**.
4. **Rank and review.** Multiple signs come first, then more connected lifts, more distinct observations or exercises, and a larger comparable gap. At the four-week review, compare matching lift setups before and during the focus. For bracing, look at reported losses alongside changes in comparable sets. For a supporting lift, repeat the named movement at the same setup and rep count.

APEX runs these rules locally. The supporting relationships encode coaching judgment about a movement’s role. Fatigue, setup, technique, and programming can create similar patterns. Set counts supply exposure context. Even a successful focus block adds evidence for a hypothesis, since other parts of training may change at the same time.

## Possible contributors and daily plan focus

| Possible contributor | Goal lift and supporting evidence | Focus exercise |
| --- | --- | --- |
| Core bracing (abs and obliques) | Bench, squat, or deadlift with repeated reports of losing the brace | Plank |
| Triceps strength | Bench with a gap on close-grip bench, floor press, or an isolated triceps exercise | Triceps pushdown |
| Upper-back strength and stability | Bench with a barbell or chest-supported row gap. Conventional deadlift with a barbell row gap. | Chest-supported dumbbell row |
| Quadriceps strength | Squat with a gap on front squat, hack squat, or leg extension | Goblet squat |
| Spinal erector strength | Squat or conventional deadlift with a qualifying good morning benchmark | 45° back extension |
| Hamstring strength | Conventional deadlift with a Romanian deadlift benchmark gap | Leg curl |
| Glute strength | Conventional deadlift with a hip thrust benchmark gap | Barbell hip thrust |

Sumo deadlift can contribute bracing reports. Supporting strength comparisons for sumo need style-specific catalog links. Grip remains a candidate to investigate with deadlift grip reports and timed work such as farmer’s carries. The current load-and-rep benchmark needs comparable completed sets and has no equivalent for timed grip work. Other possibilities, such as the chest or front delts on bench and the adductors on squat, can appear in sticking-point guidance and need more specific evidence for a plan focus.

The generated daily plan considers the highest-ranked priority with **Multiple signs** when it connects to one of the day’s main or supporting lifts. An athlete-selected four-week focus takes precedence. The **Include suggested goal work** control on the Plan screen saves the athlete’s preference. The planner prioritizes or trades one optional accessory slot when the exercise fits today’s time, readiness, equipment, and restrictions. It protects the main lifts, warm-ups, and rest periods and shows the reason when focus work is deferred.

The next priority is to capture exact source sets and preserve the starting evidence and exercise adherence for each focus. Review could then show which part changed, which lifts improved, and how often similar changes held up across blocks. Add new relationships with a documented movement, region, phase, and confidence basis. Keep tentative links visible as such while athletes gather comparable evidence.

[Priority rules](../src/domain/strength/goalPriorities.ts) · [Benchmark matching](../src/domain/strength/benchmarks.ts) · [Exercise relationships](../src/domain/catalog/graph.ts) · [Planner](../src/domain/planner/generate.ts)
