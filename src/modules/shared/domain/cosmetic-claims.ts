/**
 * Garde cosmétique partagée (§11.6 & §13.1 — Réglementation cosmétique & Loi 2021-25) :
 * détecte les allégations thérapeutiques / médicales interdites dans les avis clients
 * et les articles éditoriaux (aucune promesse de guérir ou traiter une maladie).
 */
const PROHIBITED_MEDICAL_CLAIM_PATTERNS: ReadonlyArray<RegExp> = [
  /\bgueri(?:t|r|s|ssent|son|ra)?\b/i,
  /\bsoigne(?:r|nt|ra)?\b/i,
  /\btraite(?:ment|r|nt)?\s+(?:l['’]|les|le|la|du|de|des|mon|ma|mes)?\s*(?:eczema|psoriasis|dermatite|acne|mycose|champignon|infection|maladie|plaie|brulure|ulcere|diabete|cancer|allergie|urticaire|zona|herpes)\b/i,
  /\b(?:eczema|psoriasis|dermatite|mycose|infection|ulcere|diabete|cancer|zona|herpes|fongique|antibiotique|corticoide|medicament|pharmaceutique|therapeutique|prescription|posologie)\b/i,
  /\befface(?:r|nt)?\s+(?:definitivement\s+)?(?:les\s+)?(?:cicatrices|vergetures|maladies)\b/i,
  /\bfait\s+disparaitre\s+(?:les\s+)?(?:cors|verrues|mycoses|maladies)\b/i,
  /\bfaj(?:j|e|al)?\s+(?:feebar|yaram|eczema|maladie)\b/i,
]

function normalizeClaimText(input: string): string {
  return input
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function containsProhibitedMedicalClaim(text: string): boolean {
  const normalized = normalizeClaimText(text)
  if (!normalized) return false
  return PROHIBITED_MEDICAL_CLAIM_PATTERNS.some((rx) => rx.test(normalized))
}
