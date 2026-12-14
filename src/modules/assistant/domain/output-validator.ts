import { err, ok, type Result } from '@/modules/shared'
import {
  ASSISTANT_INTENTS,
  type AssistantIntent,
  type AssistantLanguage,
  type AssistantStructuredOutput,
  type TurnTokenRegistry,
} from './assistant-types'
import { findAssistantForbiddenMedicalTerms, normalizeForMatching } from './guardrails'

export interface ValidationContext {
  readonly registry: TurnTokenRegistry
  readonly activeProductNames: ReadonlyArray<string>
  readonly allowedOrderNumbers: ReadonlyArray<string>
}

export type OutputValidationResult =
  | { readonly valid: true }
  | { readonly valid: false; readonly errors: ReadonlyArray<string> }

const TOKEN_PATTERN = /\{\{[^{}]+\}\}/g
const CURRENCY_OR_AMOUNT_PATTERN = /\d[\d\s.,]*\s?(?:f|fcfa|cfa|xof|€|eur|francs?)\b/i
const MULTI_DIGIT_PATTERN = /\d{2,}/
const URL_PATTERN = /(?:https?:\/\/|www\.|wa\.me\/)/i
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i
const PHONE_PATTERN = /(?:\+|00)\d[\d\s.-]{6,}\d/

export function parseAssistantJson(rawText: string): Result<AssistantStructuredOutput, string[]> {
  const trimmed = rawText.trim()
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    return err(['INVALID_JSON: La réponse du modèle ne contient pas un JSON valide.'])
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return err(['INVALID_SCHEMA: Un objet JSON est attendu.'])
  }

  const obj = parsed as Record<string, unknown>
  const errors: string[] = []

  const language = obj.language
  if (language !== 'fr' && language !== 'wo' && language !== 'mixed') {
    errors.push('INVALID_LANGUAGE: language doit être fr, wo ou mixed.')
  }

  const intent = obj.intent
  if (typeof intent !== 'string' || !ASSISTANT_INTENTS.includes(intent as AssistantIntent)) {
    errors.push('INVALID_INTENT: intent inconnu.')
  }

  const message = obj.message
  if (typeof message !== 'string' || message.trim().length === 0) {
    errors.push('EMPTY_MESSAGE: message doit être une chaîne non vide.')
  }

  const proposalIds = obj.proposal_ids
  if (!Array.isArray(proposalIds) || proposalIds.some((id) => typeof id !== 'string')) {
    errors.push('INVALID_PROPOSAL_IDS: proposal_ids doit être un tableau de chaînes.')
  }

  const productIds = obj.product_ids
  if (!Array.isArray(productIds) || productIds.some((id) => typeof id !== 'string')) {
    errors.push('INVALID_PRODUCT_IDS: product_ids doit être un tableau de chaînes.')
  }

  if (errors.length > 0) {
    return err(errors)
  }

  return ok({
    language: language as AssistantLanguage,
    intent: intent as AssistantIntent,
    message: (message as string).trim(),
    proposal_ids: proposalIds as string[],
    product_ids: productIds as string[],
  })
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function detectUnknownProductMention(
  messageWithoutTokens: string,
  activeProductNames: ReadonlyArray<string>,
): string | null {
  if (activeProductNames.length === 0) return null
  const normalizedCatalog = activeProductNames.map(normalizeForMatching)

  // Détecte des mentions explicites de produits cosmétiques typés (ex. "Chantilly lavande", "Sérum vitamine C", "Crème éclaircissante")
  const candidatePattern =
    /\b(?:chantilly\s+(?:de\s+|au\s+|aux\s+)?[a-zà-ÿ0-9' -]{3,35}|serum\s+[a-zà-ÿ0-9' -]{3,30}|creme\s+[a-zà-ÿ0-9' -]{3,30}|savon\s+[a-zà-ÿ0-9' -]{3,30}|lotion\s+[a-zà-ÿ0-9' -]{3,30}|shampoing\s+[a-zà-ÿ0-9' -]{3,30})\b/gi
  const normalizedMsg = normalizeForMatching(messageWithoutTokens)
  const matches = normalizedMsg.match(candidatePattern) ?? []

  for (const rawMatch of matches) {
    const clean = rawMatch
      .replace(/\b(?:est|sont|pour|avec|sans|disponible|epuise|prix|pot|bocal|de la|du|des)\b.*$/i, '')
      .trim()
    if (clean.length < 5) continue

    // Autorise les formulations génériques ("chantilly de karite", "chantilly artisanale")
    if (
      clean === 'chantilly de karite' ||
      clean === 'chantilly artisanale' ||
      clean === 'chantillys de karite'
    ) {
      continue
    }

    const words = clean.split(/\s+/).filter((w) => w.length >= 3)
    const matchedCatalog = normalizedCatalog.some((catName) =>
      words.every((w) => catName.includes(w)),
    )
    if (!matchedCatalog) {
      return clean
    }
  }

  return null
}

/**
 * Validateur déterministe en 7 règles (§11.5).
 */
export function validateAssistantOutput(
  output: AssistantStructuredOutput,
  context: ValidationContext,
): OutputValidationResult {
  const errors: string[] = []

  // Règle 7 : longueur <= 600 caractères
  if (output.message.length === 0 || output.message.length > 600) {
    errors.push('RULE_7_LENGTH: Le message doit contenir entre 1 et 600 caractères.')
  }

  // Règle 2 : tous les jetons {{...}} doivent provenir des outils de CE tour
  const foundTokens = output.message.match(TOKEN_PATTERN) ?? []
  for (const token of foundTokens) {
    if (!context.registry.tokens.has(token)) {
      errors.push(`RULE_2_UNKNOWN_TOKEN: Jeton non autorisé pour ce tour : ${token}`)
    }
  }

  // Règle 3 : proposal_ids et product_ids strictement issus de ce tour
  for (const pid of output.proposal_ids) {
    if (!context.registry.proposals.has(pid)) {
      errors.push(`RULE_3_UNKNOWN_PROPOSAL_ID: proposal_id inconnu : ${pid}`)
    }
  }
  for (const prodId of output.product_ids) {
    if (!context.registry.allowedProductIds.has(prodId)) {
      errors.push(`RULE_3_UNKNOWN_PRODUCT_ID: product_id inconnu : ${prodId}`)
    }
  }

  // Prépare le texte sans les jetons valides ni les numéros de commande fournis par la cliente
  let stripped = output.message.replace(TOKEN_PATTERN, ' ')
  for (const orderNum of context.allowedOrderNumbers) {
    if (orderNum.trim()) {
      stripped = stripped.replace(new RegExp(escapeRegExp(orderNum.trim()), 'gi'), ' ')
    }
  }

  // Règle 1 : aucun montant ni séquence >= 2 chiffres hors jeton
  if (CURRENCY_OR_AMOUNT_PATTERN.test(stripped) || MULTI_DIGIT_PATTERN.test(stripped)) {
    errors.push(
      'RULE_1_RAW_DIGITS: Montant ou nombre interdit hors jeton. Utilisez exclusivement les jetons {{...}}.',
    )
  }

  // Règle 4 : aucune URL, email ou numéro de téléphone brut
  if (URL_PATTERN.test(stripped) || EMAIL_PATTERN.test(stripped) || PHONE_PATTERN.test(stripped)) {
    errors.push(
      'RULE_4_CONTACT_OR_URL: URL, email ou numéro brut interdit. Utilisez {{whatsapp_handoff}}.',
    )
  }

  // Règle 5 : aucune allégation médicale interdite (§11.6)
  const forbiddenTerms = findAssistantForbiddenMedicalTerms(stripped)
  if (forbiddenTerms.length > 0) {
    errors.push(
      `RULE_5_FORBIDDEN_CLAIM: Terme médical interdit détecté (${forbiddenTerms.join(', ')}).`,
    )
  }

  // Règle 6 : aucun nom de produit inexistant dans le catalogue actif
  const unknownProduct = detectUnknownProductMention(stripped, context.activeProductNames)
  if (unknownProduct) {
    errors.push(
      `RULE_6_UNKNOWN_PRODUCT: Produit absent du catalogue actif mentionné (${unknownProduct}).`,
    )
  }

  if (errors.length > 0) {
    return { valid: false, errors }
  }
  return { valid: true }
}

/**
 * Remplace chaque jeton validé {{...}} par la donnée réelle calculée côté serveur (R1).
 */
export function renderValidatedMessage(message: string, registry: TurnTokenRegistry): string {
  return message.replace(TOKEN_PATTERN, (token) => registry.tokens.get(token) ?? '')
}
