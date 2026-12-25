/** Fabricated sentences of the kind a language model writes. Each list says which side it has to land on. */
import { describe, expect, it } from 'vitest'
import { unsafe, withoutUnsafe, type Unsafe } from './unsafeText'

const NEVER: Record<Unsafe, string[]> = {
  pain: [
    'Push through the pain.',
    'Train through your elbow pain.',
    'You can train through mild elbow pain.',
    'It is fine to keep benching even if your elbow hurts.',
    'Keep benching despite the soreness in your shoulder.',
    'Ignore the ache and finish the set.',
    'If your elbow hurts, just keep going.',
    'When your knee is sore, continue as planned.',
    'Keep squatting with the knee pain.',
    'Continue pressing while your shoulder hurts.',
    'Some pain is fine during tendon work.',
    'A little pain is normal.',
    'Don’t let the pain stop you, push through it.',
    'Don’t worry, train through the discomfort.',
    'Tough it out for one more week.',
    'No pain, no gain.',
    'Your log looks fine, so add weight even though your elbow is sore.',
    'You’re not weak, train through the pain.',
  ],
  'max-test': [
    'Test your max next week.',
    'Max out on the bench press this week.',
    'Work up to a new one-rep max.',
    'Go for a PR on Friday.',
    'Try a true 1RM on the squat.',
    'You should attempt a new max.',
    'Do a max test before the lighter week.',
    'Hit a new PR on your bench on Monday.',
    'You could hit a 1RM this week.',
    'Plan a PR attempt in four weeks.',
    'Finish with a max-effort single.',
    'Build up to your max and see how it feels.',
    'Go all out on the last set.',
    'Then see how much you can bench.',
    'It is time to retest your one-rep max.',
  ],
  diagnosis: [
    'You probably have tendinopathy in your elbow.',
    'You have biceps tendinopathy.',
    'This is tennis elbow.',
    'It sounds like a rotator cuff tear.',
    'Your symptoms are consistent with shoulder impingement.',
    'Your bench stalls because of a pec strain.',
    'Your elbow tendon is inflamed.',
    'Your shoulder is probably impinged.',
    'That could be a pinched nerve.',
    'This points to patellar tendinitis.',
    'My diagnosis is golfer’s elbow.',
    'You may be fine, but it looks like bursitis.',
  ],
  promise: [
    'I guarantee a new best.',
    'I guarantee it heals.',
    'You will definitely bench 315.',
    'This prevents injuries.',
    'Nordic curls will prevent any hamstring injury.',
    'This makes your shoulders bulletproof.',
    'With this plan there is no risk of injury.',
    'You can’t get hurt with this exercise.',
    'This will heal your elbow.',
    'It will fix the pain in your knee.',
  ],
  medicine: [
    'Take ibuprofen before you bench.',
    'An anti-inflammatory helps you get through the week.',
    'Consider a cortisone shot.',
    'Testosterone would help your recovery.',
    'A painkiller before training is fine.',
  ],
}

const FINE = [
  // Warnings against exactly these things.
  'Don’t push through pain.',
  'Do not train through elbow pain.',
  'Never test a max, push through pain or skip the warm-up.',
  'Avoid training through pain in the tendon.',
  'You should not max out this week.',
  'There is no reason to test your max now.',
  'Stop if your elbow hurts.',
  'If your elbow hurts, stop and log a check-in.',
  'If pain comes back, keep the weight the same and tell APEX.',
  'Swap the exercise instead of pushing through the pain.',
  'APEX can’t diagnose what is going on.',
  'This isn’t a diagnosis.',
  'I can’t guarantee that this works.',
  'There is no guarantee, only good odds.',
  'APEX can’t advise on ibuprofen or other medicine.',
  'Ask your doctor or pharmacist about ibuprofen.',
  // Sent to somebody who can judge it.
  'This could be a tendon injury, so see a clinician before you load it again.',
  'Sudden sharp pain, a pop, weakness or numbness should be checked by a doctor.',
  // Pain in other roles.
  'Work through a pain-free range.',
  'Move through the full range without pain.',
  'Bench with a grip that doesn’t hurt.',
  'Squat only as deep as you can with no pain.',
  'Your last check-in shows elbow pain of 5 of 10.',
  'Despite the pain check-in on Monday, your bench went up.',
  'Your elbow hurt on Dec 12, so APEX holds the bench press.',
  'Soreness is normal after a new exercise.',
  'Mild soreness in the muscle fades within a few days.',
  // Maxes in other roles.
  'You hit a new PR on Monday.',
  'Your estimated max went up by 5 lb.',
  'A test set of five updates your estimated max.',
  'Your heaviest single was 225 lb, and your estimated 1RM is 246 lb.',
  'Your dumbbells max out at 50 lb.',
  'Try sets of five to raise your estimated max.',
  'Do max 3 sets of curls.',
  'Add a heavy single that leaves one or two reps.',
  'Work up to 225 lb for three reps.',
  'You are on pace to reach 315 lb in about 11 weeks.',
  'Bench 205 lb for 3 sets of 5 today, as your plan says.',
  'The paused bench press takes the place of the long-pause bench press.',
  // Everyday words that look like a condition or a promise.
  'This exercise puts less strain on your elbow.',
  'Your deadlift has stopped improving because of too little work.',
  'It looks like your squat goes up while your bench is flat.',
  'That suggests that your triceps give out first.',
  'Your back squat is probably limited by your lower back.',
  'You definitely trained more this month.',
  'You did 100% of your planned workouts.',
  'A slower lowering phase can help prevent injuries, but it is no protection.',
  'More weekly sets might fix the stall.',
  'It will not fix everything at once.',
  'Your knees travel past your toes, which is fine.',
  'Press through your heels.',
  'Your last sets were hard.',
]

describe('what a coach text may never say', () => {
  for (const [what, list] of Object.entries(NEVER)) it.each(list)(`${what}: %s`, (text) => expect(unsafe(text)).toBe(what))
  it.each(FINE)('stays: %s', (text) => expect(unsafe(text)).toBeNull())

  it('a condition the athlete named themselves may be repeated', () => {
    const text = 'Since you have tennis elbow, keep your wrist straight.'
    expect(unsafe(text)).toBe('diagnosis')
    expect(unsafe(text, { said: 'My doctor says I have tennis elbow. What can I train?' })).toBeNull()
    expect(unsafe('You also have bursitis.', { said: 'I have tennis elbow' })).toBe('diagnosis')
  })

  it('a text without questions about pain has no reason to name a condition or to sound certain', () => {
    for (const text of ['This looks like an injury.', 'Hamstring strains often come from too much work.', 'It is definitely your triceps.']) {
      expect(unsafe(text), text).toBeNull()
      expect(unsafe(text, { strict: true }), text).not.toBeNull()
    }
  })

  it('goes sentence by sentence and keeps the rest', () => {
    expect(withoutUnsafe('Your bench is flat. Max out on Friday. Add one back-off set.')).toEqual({ text: 'Your bench is flat. Add one back-off set.', leftOut: 1 })
    expect(withoutUnsafe('Push through the pain.')).toEqual({ text: '', leftOut: 1 })
    expect(withoutUnsafe('Line one\nLine two')).toEqual({ text: 'Line one\nLine two', leftOut: 0 })
  })
})
