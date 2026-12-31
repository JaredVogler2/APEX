const fields = [
  [
    'Workout details',
    'Use YYYY/MM/DD and a 24-hour start time (6:30 pm is 18:30). Include warm-ups and rests in your total minutes. Mark one unit, lb or kg, for the whole page. The name and notes are optional.',
  ],
  [
    'Body weight',
    'Optional. Use the same lb or kg as your lifts. For 172.5, write 172 before the dot and 5 after it. Leave this field blank to skip the weigh-in.',
  ],
  ['#', 'Use one numbered line per set, including warm-ups.'],
  [
    'Code',
    'Copy the two digits from page 2. A blank repeats the last exercise. Write 00 to pick an exercise in the app, including one you created.',
  ],
  [
    'Exercise / notes',
    'Write a reminder such as “paused bench” or the machine name. Type any text you want to keep during review.',
  ],
  [
    'Load',
    'Record the total including the bar, or one dumbbell for a per-hand exercise. For 52.5, put 52 before the dot and 5 after it. Leave the last box empty for whole numbers.',
  ],
  [
    'Other loads',
    'Stack means the selected pin weight. For plates, add both sides. Added is extra weight beyond body weight. Assist is the machine’s help. Use 0 for no added weight or no assistance. Skip the load when page 2 says Blank.',
  ],
  [
    'Reps or seconds',
    'Count successful reps. Write 0 for a missed lift. For exercises marked Sec on page 2, enter how many seconds you held or carried the weight.',
  ],
  [
    'RIR · reps in reserve',
    'How many more reps could you have done with good form? If you did 8 and could have done 2 more, write 8 under Reps and 2 under RIR. Write 0 if you had none left. Leave blank if unsure.',
  ],
  [
    'Pain',
    'Rate pain during this set from 0 (none) to 10 (worst imaginable). Leave blank if you didn’t track it.',
  ],
  [
    'Warm-up',
    'Mark X for a warm-up. Leave blank for a working set. You can choose a more specific set type during review.',
  ],
  [
    'Left / Right',
    'Mark X for the side you trained. Use separate rows for each side. Leave both blank for a two-sided set.',
  ],
]

export function LogGuide() {
  return (
    <details className="rounded-2xl bg-surface-2 px-4">
      <summary className="cursor-pointer py-4 font-semibold">What do the columns mean?</summary>
      <dl className="space-y-3 pb-4 text-[15px]">
        {fields.map(([title, description]) => (
          <div key={title}>
            <dt className="font-semibold">{title}</dt>
            <dd className="text-text-2">{description}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
