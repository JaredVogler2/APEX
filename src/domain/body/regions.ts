/**
 * Body regions (where an athlete reports symptoms) and connective-tissue groups (what exercise
 * metadata says is loaded). Mapping is a coarse, conservative proxy for safety gating and exposure
 * summaries — not anatomy-grade localisation and never a diagnosis.
 */
export const REGION_IDS = [
  'neck',
  'shoulder',
  'chest',
  'upper-back',
  'elbow',
  'wrist-hand',
  'lower-back',
  'hip',
  'groin',
  'glute',
  'hamstring',
  'thigh-front',
  'knee',
  'calf',
  'achilles-ankle',
  'foot',
] as const
export type RegionId = (typeof REGION_IDS)[number]

export const TISSUE_IDS = [
  'pec-tendon',
  'rotator-cuff',
  'proximal-biceps',
  'distal-biceps',
  'distal-triceps',
  'elbow-flexor-origin',
  'elbow-extensor-origin',
  'wrist-finger-flexors',
  'cervical-upper-trap',
  'lumbar-spine',
  'patellar-tendon',
  'quadriceps-tendon',
  'achilles-tendon',
  'adductor-tendons',
  'proximal-hamstring',
  'gluteal-tendons',
  'hip-flexors',
  'plantar-foot',
] as const
export type TissueId = (typeof TISSUE_IDS)[number]

export const REGION_LABEL: Record<RegionId, string> = {
  neck: 'Neck',
  shoulder: 'Shoulder',
  chest: 'Chest / pec',
  'upper-back': 'Upper back',
  elbow: 'Elbow',
  'wrist-hand': 'Wrist / hand',
  'lower-back': 'Lower back',
  hip: 'Hip (side/front)',
  groin: 'Groin / inner thigh',
  glute: 'Glute / sit bone',
  hamstring: 'Hamstring',
  'thigh-front': 'Front of thigh',
  knee: 'Knee',
  calf: 'Calf',
  'achilles-ankle': 'Achilles / ankle',
  foot: 'Foot',
}

/** The plain word for an area, for the middle of a sentence ("shoulder pain"). */
export const REGION_WORD: Record<RegionId, string> = {
  neck: 'neck',
  shoulder: 'shoulder',
  chest: 'pec',
  'upper-back': 'upper back',
  elbow: 'elbow',
  'wrist-hand': 'wrist',
  'lower-back': 'lower back',
  hip: 'hip',
  groin: 'groin',
  glute: 'glute',
  hamstring: 'hamstring',
  'thigh-front': 'thigh',
  knee: 'knee',
  calf: 'calf',
  'achilles-ankle': 'ankle',
  foot: 'foot',
}

export const TISSUE_LABEL: Record<TissueId, string> = {
  'pec-tendon': 'Pec tendon',
  'rotator-cuff': 'Rotator cuff',
  'proximal-biceps': 'Biceps (shoulder end)',
  'distal-biceps': 'Biceps (elbow end)',
  'distal-triceps': 'Triceps tendon',
  'elbow-flexor-origin': 'Inner elbow (wrist flexors)',
  'elbow-extensor-origin': 'Outer elbow (wrist extensors)',
  'wrist-finger-flexors': 'Wrist & grip',
  'cervical-upper-trap': 'Neck & upper traps',
  'lumbar-spine': 'Lower back',
  'patellar-tendon': 'Patellar tendon',
  'quadriceps-tendon': 'Quadriceps tendon',
  'achilles-tendon': 'Achilles tendon',
  'adductor-tendons': 'Adductors (groin)',
  'proximal-hamstring': 'Upper hamstring',
  'gluteal-tendons': 'Gluteal tendons (side hip)',
  'hip-flexors': 'Hip flexors',
  'plantar-foot': 'Foot',
}

/** Tissues plausibly involved when a symptom is reported in a region (conservative superset). */
export const REGION_TISSUES: Record<RegionId, readonly TissueId[]> = {
  neck: ['cervical-upper-trap'],
  shoulder: ['rotator-cuff', 'proximal-biceps', 'pec-tendon'],
  chest: ['pec-tendon'],
  'upper-back': ['cervical-upper-trap', 'rotator-cuff'],
  elbow: ['distal-biceps', 'distal-triceps', 'elbow-flexor-origin', 'elbow-extensor-origin'],
  'wrist-hand': ['wrist-finger-flexors', 'elbow-flexor-origin', 'elbow-extensor-origin'],
  'lower-back': ['lumbar-spine'],
  hip: ['gluteal-tendons', 'hip-flexors'],
  groin: ['adductor-tendons', 'hip-flexors'],
  glute: ['gluteal-tendons', 'proximal-hamstring'],
  hamstring: ['proximal-hamstring'],
  'thigh-front': ['quadriceps-tendon', 'hip-flexors'],
  knee: ['patellar-tendon', 'quadriceps-tendon'],
  calf: ['achilles-tendon'],
  'achilles-ankle': ['achilles-tendon'],
  foot: ['plantar-foot', 'achilles-tendon'],
}

export const UPPER_LIMB_TISSUES: readonly TissueId[] = [
  'pec-tendon',
  'rotator-cuff',
  'proximal-biceps',
  'distal-biceps',
  'distal-triceps',
  'elbow-flexor-origin',
  'elbow-extensor-origin',
  'wrist-finger-flexors',
]

export function isRegionId(s: string): s is RegionId {
  return (REGION_IDS as readonly string[]).includes(s)
}
export function isTissueId(s: string): s is TissueId {
  return (TISSUE_IDS as readonly string[]).includes(s)
}
