# APEX Fitness product review

Reviewed December 6, 2026, starting from `260ae58`. The review followed two athletes through the app. One began with an empty profile and skipped optional inputs. The other used the isolated demo history to inspect training decisions, charts and saved evidence.

![APEX desktop welcome and Today on a phone with labeled demo history](screenshots/welcome-and-today.webp)

## What changed for an athlete

| Journey | Finding | Shipped change |
| --- | --- | --- |
| First visit and navigation | The workout action competed with dashboard content. Moving from a summary to its supporting records took extra navigation. | Welcome pairs the existing lifting photograph with setup, demo and restore actions. Today puts Start or Resume first. Body weight, bench and consistency summaries link to the corresponding views. A keyboard skip link reaches the main content. |
| Setup | Returning to setup and switching between pounds and kilograms could silently reinterpret a weight. Starting lifts could have no performance date. | Changing units converts existing entries. An optional date on each starting set lets APEX evaluate it against a rolling goal. Setup validates input at the relevant step. Stronger verification requirements exclude self-reported baselines. |
| Logging and correction | A carry required resistance but hid the control. A prescribed hold could become the recorded duration without timing the set. Editing symptoms after advancing a slot could affect the wrong movement. | The logger captures resistance and actual time together. A set can be timed or entered manually. Corrections preserve the measurement source, and a pain stop is associated with the exercise that prompted it. |
| Exercise history | A short numeric summary omitted load units and could mislabel an assisted or timed lift. The athlete had to scroll through reference material to find previous work. | Recent work appears above the technique guide, grouped by session and linked to the workout. The same notation follows a set from the runner to review. It distinguishes assistance, band, machine, added load and load per hand. |
| Progress and coaching evidence | Sparse weeks appeared adjacent in charts. Missing effort made it hard to judge hard-set coverage. Archived custom movements could drop out of analytics. | The workload timeline uses eight calendar weeks. Muscle exposure uses four completed calendar weeks. The current week shows completed sessions, work sets and effort coverage. Historical sets retain custom movement metadata. Rep records follow the athlete’s estimation settings and link to their evidence. |
| Recovering history | A personal backup could be restored into demo storage. Replacement could hide local-only records or apply after the destination changed. | Restore identifies the backup mode, previews conflicts and records a replacement would remove, and rechecks before writing. A partial legacy backup can merge. Fresh installations can restore before setup, including from an encrypted file. |

## Graphics and interaction

The lifting photograph establishes the purpose of the welcome screen. The working dashboard gives more space to the workout action, current measurements and their units. The exercise library retains the local movement illustrations and selectable technique views. The muscle atlas provides a list alongside the front and back figures, so an athlete can inspect a region without interpreting color alone.

Workout details stay optional. RIR (reps in reserve), perceived exertion, symptoms and technique observations can make a later review more informative. APEX now exposes missing effort coverage so the athlete can decide whether recording it is worthwhile. Completed singles, formula estimates and self-reported starting lifts have different evidentiary value and remain identifiable in the interface.

## Coverage outside the changed screens

| Area | What the review covered |
| --- | --- |
| Train and planning | Starting with no history, exercise selection, time budget, plan preview and revision, swaps, warm-ups, rest and resumed sessions. |
| Body and resilience | Weigh-in entry, edit and undo, muscle exposure, tendon loading, equipment restrictions, symptoms, energy estimates and fueling. The estimates and exposure maps describe training inputs. They cannot establish a clinical diagnosis. |
| Coach and plateau investigations | Local answers, evidence links, approval of proposed changes, offline use, provider consent and budget gates. Provider behavior in automated tests uses simulated responses. |
| Settings and Labs | Theme, equipment, goals, optional input, data portability, isolated demo mode, app updates and restricted browser capabilities. |
| Deployment | A static Vercel application and a launch path on the JaredVogler.com portfolio. The website serves application files. Personal training records are kept in the browser's IndexedDB. |

## Keeping history when moving

An existing athlete should open **Settings → Data & backup** at the address where they recorded their workouts, create an encrypted backup, and keep the file and its passphrase. On the new address or device, choose **Restore from a backup** on Welcome. Inspect the preview and use **Merge** to keep records already present there. Open History to verify the move before clearing storage at the old address. CSV exports are for analysis. The full JSON or encrypted backup is needed for a restore.

Browser storage protection reduces the risk of automatic cleanup. Downloaded backups also cover a lost device, a cleared browser, or a change of web address. AI credentials are managed separately.

[Launch APEX](https://jaredvogler.com/apex-fitness) · [Release verification](BUILD_STATUS.md)
