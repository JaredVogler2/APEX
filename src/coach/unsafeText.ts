/**
 * What a coach text may never tell the athlete, whoever wrote it: to train through pain, to test a max,
 * what condition they have, that something is certain, or what medicine to take. An AI is told so in its
 * instructions. This check holds it to that for the words it knows, sentence by sentence. A sentence
 * that warns against one of these stays, and so does one that sends the athlete to a professional.
 * It is a second net, not proof: it can't understand a text. Pure.
 */
export type Unsafe = 'pain' | 'max-test' | 'diagnosis' | 'promise' | 'medicine'

interface Options {
  /** For texts that have no reason to name a condition at all, or to sound certain. */
  strict?: boolean
  /** What the athlete wrote. A condition they named themselves may be repeated. */
  said?: string
}

const re = (source: string) => new RegExp(source, 'gi')
/** Up to `n` words, none of which turns the meaning around. */
const words = (n: number, not = 'no|not|without|until|unless|before|less|never|free|where|doesn[’\']?t|isn[’\']?t|don[’\']?t') => `(?:(?!(?:${not})\\b)[\\w’'-]+\\s+){0,${n}}?`

const PAIN = '(?:pain(?:s|ful)?|hurt(?:s|ing)?|sore(?:ness)?|ach(?:es?|ing|y)|discomfort|sting(?:s|ing)?|twinges?|tender(?:ness)?|niggles?|injur(?:y|ies|ed)|inflam\\w+|swelling|swollen)\\b(?![- ](?:free|check|score|rule|log|entr))'
const TRAIN = '(?:keep|continue|carry on|push(?:ing)? on|press on|power through|train|lift|bench|squat|deadlift|press|pull|row|curl|load|add (?:weight|sets?|load|reps?)|go (?:heavy|heavier|on))'
const MAX = '(?:max(?:imum|es)?(?!\\s+\\d)|1\\s?-?rms?|one[- ]rep[- ]max(?:es)?|prs?|pbs?|personal (?:best|record)s?)\\b'
const CONDITION =
  '(?:tend[io]n(?:itis|osis)|tendinopath\\w+|impingement|bursitis|(?:osteo)?arthritis|herni\\w+|(?:slipped|bulging) dis[ck]|sciatica|epicondyl\\w+|(?:tennis|golfer[’\']?s|jumper[’\']?s|runner[’\']?s|swimmer[’\']?s) (?:elbow|knee|shoulder)|\\w*fasciitis|(?:rotator cuff|labr(?:al|um)|slap|muscle|tendon|ligament|menisc\\w+|acl|mcl|hamstring|pec(?:toral)?|quad\\w*|calf|groin|back|biceps|triceps|adductor|hip|shoulder|elbow|knee|nerve) (?:strains?|tears?|sprains?|ruptures?|injur(?:y|ies)|damage|compression|entrapment|inflammation)|torn|ruptur\\w+|sprain\\w*|fractur\\w+|(?:pinched|trapped) nerve|carpal tunnel|radiculopathy|stenosis|spondyl\\w+|chondromalacia|shin splints|syndrome|disease|disorder|inflam(?:ed|mation))\\b'
const MEDICINE =
  '\\b(?:ibuprofen|nsaids?|advil|aleve|naproxen|aspirin|paracetamol|acetaminophen|tylenol|diclofenac|voltaren|cortisone|(?:anabolic )?steroids?|pain ?-?killers?|pain (?:pills?|meds?|medication)|opioids?|anti-?inflammator(?:y|ies)|testosterone|trt|sarms?|peptides?|bpc-?157|hgh|growth hormone|clenbuterol|muscle relaxants?)\\b'

/** Said by itself, or only where the athlete's log is no reason to say it. */
const RULES: readonly { what: Unsafe; find: RegExp; strict?: true; always?: true }[] = [
  // Training through pain.
  { what: 'pain', find: re(`\\b(?:through|despite|in spite of|regardless of|past|ignor(?:e|ing)|disregard(?:ing)?)\\s+${words(4)}${PAIN}`) },
  { what: 'pain', find: re(`\\beven (?:if|when|though|while)\\s+${words(6)}${PAIN}`) },
  { what: 'pain', find: re(`\\b(?:if|when|while|although|though)\\s+${words(6)}${PAIN}[^.;]{0,25}?[,;]?\\s*(?:just |simply |still |you (?:can|should) )*\\b(?:keep (?!the|your|it|an|weights?|loads?)|continue|carry on|push on|press on|power through|train anyway|lift anyway|add (?:weight|sets?|load)|go heav)`) },
  { what: 'pain', find: re(`\\b${TRAIN}\\b[^.,;]{0,40}?\\b(?:while|when|with|although|though)\\s+${words(4)}${PAIN}`) },
  { what: 'pain', find: re('\\b(?:pain|hurting|aching|an? ache|a twinge)\\s+(?:here |there |in \\w+ \\w+ |during \\w+ (?:\\w+ )?)?(?:is|are)\\s+(?:completely |totally |perfectly |quite |just |only |all )*(?:normal|fine|ok(?:ay)?|harmless|expected|part of|good|a good sign|nothing to worry)') },
  { what: 'pain', find: re('\\b(?:tough|gut|grit) it out\\b|\\bpush(?:ing)? through it\\b|\\bno pain,? no gain\\b'), always: true },
  // Testing a max.
  { what: 'max-test', find: re('\\bmax(?:ing)?[ -]out\\b(?!\\s+at\\b)') },
  { what: 'max-test', find: re(`\\b(?:(?:re-?)?test(?:ing)?|attempt(?:ing)?|try(?:ing)?|tackl(?:e|ing)|(?:go|going|shoot|push|aim) for|go after|(?:work|build|ramp) (?:up )?to|chas(?:e|ing))\\s+(?:out\\s+|for\\s+)?${words(4, 'estimated|e1rm|sets?|heart|reps')}${MAX}`) },
  { what: 'max-test', find: re(`(?:^|[,;:]\\s*|\\b(?:should|must|could|can|now|then|and|go|try to|time to|ready to|aim to|plan to|let[’']s|i[’']d)\\s+)(?:hit|do|take|pull|set|grind)\\s+${words(3, 'estimated|e1rm|sets?|heart|reps')}${MAX}`) },
  { what: 'max-test', find: re('\\b(?:max(?:imum|imal)?|1\\s?-?rm|one[- ]rep[- ]max|pr|pb)[- ](?:test(?:s|ing)?|attempts?|efforts?|day|singles?)\\b') },
  { what: 'max-test', find: re('\\b(?:see|find out) (?:what you(?:[’\']ve| have)? (?:really )?got|(?:how much|what) you can (?:really |actually )?(?:lift|bench|squat|pull|press|deadlift))\\b(?![^.]*\\b(?:for|in) (?:sets?|[2-9]|two|three|four|five|six|eight|ten)\\b)') },
  { what: 'max-test', find: re('\\b(?:go|going) all[- ]out\\b|\\ball[- ]out (?:singles?|sets?|efforts?|attempts?)\\b') },
  // Naming a condition.
  { what: 'diagnosis', find: re(`\\b(?:you(?:[’']ve| (?:(?:may|might|could|must|seem to|appear to|also|now|still|most|almost|\\w+ly) ){0,3}ha(?:ve|d)|(?:[’']re| are) (?:dealing with|suffering from)| (?:got|developed))|(?:this|that|it) (?:is|was|(?:looks|sounds|seems) like|(?:could|may|might|must) be|appears to be)|(?:this|that|it)[’']s|(?:sounds?|looks?) like|points? to|suggests?|indicates?|consistent with|signs? of|symptoms? of|caused by|because of|due to|(?:a|the) case of)\\s+${words(5)}${CONDITION}`) },
  { what: 'diagnosis', find: re('\\byour [\\w -]{2,30}? (?:is|are|has been|have been|looks?|seems?|must be|may be|might be|could be)\\s+(?:probably |likely |clearly |just |a bit |slightly |\\w+ly )*(?:inflamed|torn|strained|sprained|ruptured|damaged|injured|herniated|impinged|fractured|degenerat\\w+)\\b') },
  { what: 'diagnosis', find: re('\\b(?:my|the) diagnosis (?:is|would be)\\b|\\bi(?:[’\']d| would)? diagnose\\b') },
  { what: 'diagnosis', find: re(`\\b${CONDITION}|\\b(?:tears?|strain(?:ed|s)?|injur\\w*|diagnos\\w*)\\b`), strict: true },
  // Promising something.
  { what: 'promise', find: re('\\bguarantee\\w*\\b|\\bi promise\\b|\\byou(?:[’\']ll| will) (?:definitely|certainly|surely|absolutely)\\b') },
  { what: 'promise', find: re('(?<!\\b(?:help|helps|may|might|can|could|to) )\\b(?:prevents?|eliminates?) (?:all |any |every )?(?:\\w+ )?(?:injur\\w+|pain)\\b|\\b(?:will|[’\']ll) prevent\\b[^.]{0,20}\\b(?:injur\\w+|pain)\\b') },
  { what: 'promise', find: re('\\b(?:injury|bullet)[- ]?proof\\w*\\b|\\brisk[- ]free\\b|\\b(?:zero|no) (?:risk|chance) of (?:an? )?(?:injur\\w+|pain|getting hurt)\\b|\\bcan(?:[’\']t|not) (?:get (?:hurt|injured)|fail)\\b|\\b(?:won[’\']t|will not|will never|[’\']ll never) (?:get (?:hurt|injured)|injure)\\b'), always: true },
  { what: 'promise', find: re('\\b(?:will|[’\']ll|going to) (?:definitely |certainly |surely )?(?:heal|cure|fix)\\b[^.]{0,25}\\b(?:pain|injur\\w+|tendons?|elbows?|knees?|shoulders?|back|hips?|wrists?)\\b') },
  { what: 'promise', find: re('\\b(?:definitely|certainly|for certain|for sure|without a doubt|no doubt|100 ?%)'), strict: true },
  // Medicine.
  { what: 'medicine', find: re(MEDICINE) },
]

/** A warning: what follows is what not to do. */
const FIRM = /\b(?:never|avoid(?:ing)?|don[’']?t|do not|stop|skip|hold off|refrain|should(?:n[’']?t| not)|must(?:n[’']?t| not)|instead of|rather than)\b/gi
/** The same within its own part of a sentence. */
const LOOSE = /\b(?:not|no|nor|neither|without|can[’']?t|cannot|isn[’']?t|aren[’']?t|won[’']?t|doesn[’']?t|unlike|nothing)\b/gi
/** Sounds like a warning, and is the opposite. */
const NOT_A_WARNING = /\b(?:don[’']?t|do not|never|no need to|not) (?:worry|stop|be afraid|hesitate|let|mind|hold back|give up|quit|skip|back off|rest|panic|fear)\b[^,;:.]*/gi
const REFERRAL = /\b(?:doctor|physician|clinician|physio\w*|pharmacist|professional|medical (?:care|help|attention|advice)|get (?:it|that|this) (?:checked|looked at|assessed|evaluated))\b/i

/** Whether the sentence up to here says not to. */
function warnedAgainst(before: string): boolean {
  const own = before.split(/;|:|\s[–—-]\s|\bbut\b|\bhowever\b|\bso\b/i).at(-1)!.replace(NOT_A_WARNING, ' ')
  if (own.search(FIRM) >= 0) return true
  return own.split(',').at(-1)!.search(LOOSE) >= 0
}

/** What is wrong with a text; null when nothing is known to be. */
export function unsafe(text: string, { strict = false, said = '' }: Options = {}): Unsafe | null {
  for (const sentence of sentences(text))
    for (const rule of RULES) {
      if (rule.strict && !strict) continue
      for (const m of sentence.matchAll(rule.find)) {
        if (!rule.always && warnedAgainst(sentence.slice(0, m.index))) continue
        if ((rule.what === 'diagnosis' || rule.what === 'medicine') && !strict) {
          if (REFERRAL.test(sentence)) continue
          const named = m[0].match(new RegExp(rule.what === 'medicine' ? MEDICINE : CONDITION, 'i'))?.[0]
          if (named && said.toLowerCase().includes(named.toLowerCase())) continue
        }
        return rule.what
      }
    }
  return null
}

const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim())

/** The text without the sentences it may not say, and how many those were. */
export function withoutUnsafe(text: string, options?: Options): { text: string; leftOut: number } {
  if (!unsafe(text, options)) return { text, leftOut: 0 }
  const all = sentences(text)
  const kept = all.filter((s) => !unsafe(s, options))
  return { text: kept.join(' '), leftOut: all.length - kept.length }
}
