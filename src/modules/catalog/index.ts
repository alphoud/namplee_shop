export type {
  ProductStatus,
  VariantStatus,
  SellableVariant,
  ProductQuery,
  ProductSummary,
  ProductDetail,
  CatalogReader,
} from './ports/catalog-reader'
export {
  FORBIDDEN_MEDICAL_CLAIMS,
  findForbiddenMedicalClaims,
  mentionsOrganicBio,
  evaluatePublicationChecklist,
  sortProductsByAvailability,
  type ChecklistVariantInput,
  type ChecklistMediaInput,
  type ChecklistIngredientInput,
  type ProductPublicationCandidate,
  type PublicationChecklistResult,
  type AvailabilityBucket,
  type SortableCatalogItem,
} from './domain/publication-checklist'
