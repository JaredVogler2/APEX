/**
 * Source registry for catalog provenance and evidence tags. Keys are referenced from exercise and
 * edge metadata. "practice" marks widely used coaching convention without direct trial evidence.
 * Full citations and confidence notes: docs/SCIENCE.md.
 */
export interface SourceInfo {
  readonly citation: string
  readonly scope: string
}

export const SOURCES = {
  practice: {
    citation: 'Common strength-coaching practice (no direct trial evidence)',
    scope:
      'Exercise selection, cues and typical set-up times are conventions, not measured values.',
  },
  bohm2015: {
    citation: 'Bohm S, Mersmann F, Arampatzis A. Sports Med Open 2015;1:7',
    scope: 'Healthy adult tendon adaptation to loading (mostly lower limb).',
  },
  lazarczuk2022: {
    citation: 'Lazarczuk SL et al. Sports Med 2022;52(10):2405–2429',
    scope: 'Healthy lower-limb tendon adaptations; upper-limb data sparse.',
  },
  magnusson2019: {
    citation: 'Magnusson SP, Kjaer M. J Physiol 2019;597(5):1283–1298',
    scope: 'Review: tendon response to loading, unloading and ageing.',
  },
  kongsgaard2009: {
    citation: 'Kongsgaard M et al. Scand J Med Sci Sports 2009;19(6):790–802',
    scope: 'Heavy slow resistance in patellar tendinopathy (clinical population).',
  },
  beyer2015: {
    citation: 'Beyer R et al. Am J Sports Med 2015;43(7):1704–1711',
    scope: 'HSR vs eccentric training in Achilles tendinopathy (clinical population).',
  },
  alfredson1998: {
    citation: 'Alfredson H et al. Am J Sports Med 1998;26(3):360–366',
    scope: 'Eccentric calf training in chronic Achilles tendinosis (small sample).',
  },
  rio2015: {
    citation: 'Rio E et al. Br J Sports Med 2015;49(19):1277–1283',
    scope: 'Isometric analgesia in patellar tendinopathy (n = 6).',
  },
  holden2020: {
    citation: 'Holden S et al. J Sci Med Sport 2020;23(3):208–214',
    scope: 'Did not find superior isometric analgesia vs isotonic exercise.',
  },
  vandyk2019: {
    citation: 'van Dyk N, Behan FP, Whiteley R. Br J Sports Med 2019;53(21):1362–1370',
    scope: 'Nordic hamstring programmes in field-sport athletes.',
  },
  haroy2019: {
    citation: 'Harøy J et al. Br J Sports Med 2019;53(3):150–157',
    scope: 'Copenhagen adduction programme in male football players.',
  },
  kompf2016: {
    citation: 'Kompf J, Arandjelović O. Sports Med 2016;46(6):751–762',
    scope: 'Sticking points: mechanisms are multifactorial; not proof of a weak muscle.',
  },
  malliaras2013: {
    citation: 'Malliaras P et al. Sports Med 2013;43(4):267–286',
    scope: 'Loading programmes for Achilles/patellar tendinopathy compared.',
  },
} as const satisfies Record<string, SourceInfo>

export type SourceKey = keyof typeof SOURCES

export function isSourceKey(k: string): k is SourceKey {
  return Object.prototype.hasOwnProperty.call(SOURCES, k)
}
