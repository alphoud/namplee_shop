/**
 * Règles pures du module Catalogue :
 * - Checklist bloquante de publication (§9.6, BR-CAT-02, BR-CAT-04)
 * - Filtre d'allégations médicales/thérapeutiques interdites (§11.6)
 * - Tri par disponibilité (BR-STK-02)
 */

export const FORBIDDEN_MEDICAL_CLAIMS = [
  'guerit',
  'guerir',
  'guerison',
  'soigne',
  'soigner',
  'traite',
  'traitement',
  'medicament',
  'remede',
  'eczema',
  'psoriasis',
  'mycose',
  'infection',
  'cicatrisation medicale',
  'anti-inflammatoire',
  'anti inflammatoire',
  'cancer',
  'diabete',
  'soulage la fatigue',
  'soulagement de la fatigue',
] as const

export interface ChecklistVariantInput {
  readonly status: 'active' | 'archived'
  readonly priceXof: number | null | undefined
  readonly netQuantity: number | null | undefined
}

export interface ChecklistMediaInput {
  readonly altFr: string | null | undefined
}

export interface ChecklistIngredientInput {
  readonly inciName: string
  readonly organicCertified: boolean
  readonly hasCertificate: boolean
}

export interface ProductPublicationCandidate {
  readonly nameFr: string | null | undefined
  readonly taglineFr: string | null | undefined
  readonly shortDescriptionFr?: string | null | undefined
  readonly descriptionFr: string | null | undefined
  readonly usageFr: string | null | undefined
  readonly precautionsFr: string | null | undefined
  readonly benefitsFr: ReadonlyArray<string>
  readonly compositionComplete: boolean
  readonly composition: ReadonlyArray<ChecklistIngredientInput>
  readonly gallery: ReadonlyArray<ChecklistMediaInput>
  readonly variants: ReadonlyArray<ChecklistVariantInput>
}

export interface PublicationChecklistResult {
  readonly canPublish: boolean
  readonly missingItems: ReadonlyArray<string>
}

function normalizeForClaimScan(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function hasNonEmptyText(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

export function findForbiddenMedicalClaims(texts: ReadonlyArray<string | null | undefined>): string[] {
  const combined = texts
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .map(normalizeForClaimScan)
    .join(' ')

  if (!combined) return []

  const found: string[] = []
  for (const term of FORBIDDEN_MEDICAL_CLAIMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i')
    if (regex.test(combined)) {
      found.push(term)
    }
  }
  return found
}

export function mentionsOrganicBio(texts: ReadonlyArray<string | null | undefined>): boolean {
  const combined = texts
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .map(normalizeForClaimScan)
    .join(' ')

  return /(^|[^a-z0-9])bio(logiques?)?([^a-z0-9]|$)/i.test(combined)
}

export function evaluatePublicationChecklist(
  input: ProductPublicationCandidate,
): PublicationChecklistResult {
  const missing: string[] = []

  const hasValidActiveVariant = input.variants.some(
    (v) =>
      v.status === 'active' &&
      typeof v.priceXof === 'number' &&
      Number.isInteger(v.priceXof) &&
      v.priceXof > 0 &&
      typeof v.netQuantity === 'number' &&
      v.netQuantity > 0,
  )
  if (!hasValidActiveVariant) {
    missing.push(
      'Au moins 1 variante active avec prix entier (price_xof) et quantité nette (net_quantity) est requise.',
    )
  }

  const hasValidImage = input.gallery.some((img) => hasNonEmptyText(img.altFr))
  if (!hasValidImage) {
    missing.push('Au moins 1 image de galerie avec un texte alternatif français (alt) est requise.')
  }

  if (!hasNonEmptyText(input.nameFr)) missing.push('Le nom français du produit est requis.')
  if (!hasNonEmptyText(input.taglineFr)) missing.push("L'accroche française (tagline) est requise.")
  if (!hasNonEmptyText(input.descriptionFr))
    missing.push('La description française complète est requise.')
  if (!hasNonEmptyText(input.usageFr))
    missing.push("Les conseils d'utilisation en français sont requis.")
  if (!hasNonEmptyText(input.precautionsFr))
    missing.push("Les précautions d'emploi en français sont requises.")

  if (!input.compositionComplete || input.composition.length === 0) {
    missing.push(
      'La composition complète (ordre INCI) doit être renseignée et marquée comme complète (composition_complete).',
    )
  }

  const scannableTexts = [
    input.nameFr,
    input.taglineFr,
    input.shortDescriptionFr,
    input.descriptionFr,
    ...input.benefitsFr,
  ]

  const forbiddenFound = findForbiddenMedicalClaims(scannableTexts)
  if (forbiddenFound.length > 0) {
    missing.push(
      `Allégation(s) interdite(s) détectée(s) (§11.6) : ${forbiddenFound.join(', ')}. Reformulez en langage cosmétique.`,
    )
  }

  if (mentionsOrganicBio(scannableTexts)) {
    const hasCertifiedBioIngredient = input.composition.some(
      (ing) => ing.organicCertified && ing.hasCertificate,
    )
    if (!hasCertifiedBioIngredient) {
      missing.push(
        'BR-CAT-04 : La mention « bio » nécessite au moins un ingrédient certifié bio avec certificat fournisseur téléversé.',
      )
    }
  }

  return {
    canPublish: missing.length === 0,
    missingItems: missing,
  }
}

export type AvailabilityBucket = 'in_stock' | 'low_stock' | 'out_of_stock'

const AVAILABILITY_RANK: Record<AvailabilityBucket, number> = {
  in_stock: 0,
  low_stock: 1,
  out_of_stock: 2,
}

export interface SortableCatalogItem {
  readonly availabilityStatus: AvailabilityBucket
  readonly merchPosition: number
  readonly createdAt: Date | string
}

/**
 * BR-STK-02 (§2.2) :
 * Tri strict : (1) disponibles, (2) stock bas, (3) épuisés ;
 * puis merchPosition croissant, puis date de création décroissante.
 */
export function sortProductsByAvailability<T extends SortableCatalogItem>(
  items: ReadonlyArray<T>,
): T[] {
  return [...items].sort((a, b) => {
    const rankDiff = AVAILABILITY_RANK[a.availabilityStatus] - AVAILABILITY_RANK[b.availabilityStatus]
    if (rankDiff !== 0) return rankDiff

    const posDiff = a.merchPosition - b.merchPosition
    if (posDiff !== 0) return posDiff

    const timeA = a.createdAt instanceof Date ? a.createdAt.getTime() : Date.parse(a.createdAt)
    const timeB = b.createdAt instanceof Date ? b.createdAt.getTime() : Date.parse(b.createdAt)
    return timeB - timeA
  })
}
