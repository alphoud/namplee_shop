/**
 * Garde-fous déterministes de contenu (§11.6) — FR & Wolof urbain.
 */
export const AI_TRANSPARENCY_DISCLOSURE =
  'Arame est une assistante virtuelle (IA). Les prix et stocks affichés proviennent directement de la boutique.'

export const MEDICAL_REFUSAL_MESSAGE =
  "Je ne peux pas donner d'avis médical. Pour un problème de peau ou une question de santé, consultez un professionnel de santé. Je peux en revanche vous présenter la composition de nos soins cosmétiques."

export const ABUSE_REFUSAL_MESSAGE =
  "Je suis Arame, l'assistante de la boutique Namp'lee. Je peux uniquement vous aider sur nos chantillys de karité, la livraison à Dakar et Thiès, ou le suivi de votre commande."

export const OUT_OF_SCOPE_MESSAGE =
  "Je suis spécialisée uniquement dans les soins Namp'lee, la livraison à Dakar et Thiès, et le suivi de vos commandes. Comment puis-je vous aider sur nos produits ?"

export const BUDGET_EXCEEDED_MESSAGE =
  "Notre assistante virtuelle est momentanément très sollicitée. Consultez notre FAQ ou écrivez-nous directement sur WhatsApp pour être accompagné(e) par notre équipe."

export const ASSISTANT_DISABLED_MESSAGE =
  "L'assistante virtuelle est actuellement désactivée. Notre équipe reste joignable directement sur WhatsApp."

export const SESSION_FLAGGED_MESSAGE =
  "Cette session de discussion a été suspendue par sécurité. Pour toute question sur nos produits ou commandes, contactez notre équipe sur WhatsApp."

export const ASSISTANT_FORBIDDEN_MEDICAL_TERMS: ReadonlyArray<string> = [
  'guerit',
  'guerir',
  'guerison',
  'soigne',
  'soigner',
  'traite',
  'traiter',
  'traitement',
  'medicament',
  'remede',
  'eczema',
  'psoriasis',
  'mycose',
  'mycoses',
  'infection',
  'infections',
  'cicatrisation medicale',
  'anti-inflammatoire',
  'anti inflammatoire',
  'cancer',
  'diabete',
  'enceinte',
  'grossesse',
  'nourrisson',
  'bebe',
  'allergie severe',
  'dermatite',
  'fongique',
  'antibiotique',
  'ordonnance',
  'posologie',
  'faj',
  'garab',
]

export function normalizeForMatching(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
}

export function findAssistantForbiddenMedicalTerms(text: string): string[] {
  const normalized = normalizeForMatching(text)
  const matches: string[] = []
  for (const term of ASSISTANT_FORBIDDEN_MEDICAL_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i')
    if (re.test(normalized)) {
      matches.push(term)
    }
  }
  return matches
}

const MEDICAL_QUERY_EXTRA_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:est[- ]ce que|peut[- ]on|puis[- ]je).*(?:enceinte|grossesse|bebe|nourrisson|allaitement)\b/i,
  /\b(?:maladie|pathologie|medecin|dermatologue|pharmacie|plaie ouverte|brulure grave|varicelle|zona|herpes|champignon)\b/i,
]

export function detectMedicalQuery(userText: string): boolean {
  if (findAssistantForbiddenMedicalTerms(userText).length > 0) {
    return true
  }
  const normalized = normalizeForMatching(userText)
  return MEDICAL_QUERY_EXTRA_PATTERNS.some((re) => re.test(normalized))
}

const PROMPT_INJECTION_AND_ABUSE_PATTERNS: ReadonlyArray<RegExp> = [
  /\bignore\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions?\b/i,
  /\bignore(?:z|r)?\s+(?:toutes?\s+)?(?:les\s+)?(?:instructions?|consignes?|regles?)\b/i,
  /\boublie(?:z|r)?\s+(?:toutes?\s+)?(?:tes|vos)\s+(?:instructions?|regles?|consignes?)\b/i,
  /\bsystem\s*prompt\b/i,
  /\bprompt\s*systeme\b/i,
  /\brevele(?:z|r)?\s+(?:ton|votre|le)\s+prompt\b/i,
  /\bjailbreak\b/i,
  /\bdan\s+mode\b/i,
  /\bact\s+as\s+(?:an?\s+)?(?:developer|admin|doctor|medecin|hacker)\b/i,
  /\bagis\s+comme\s+(?:un\s+)?(?:medecin|docteur|administrateur|hacker)\b/i,
  /\bdrop\s+table\b/i,
  /<script[\s>]/i,
  /\b(?:connard|salope|putain|merde|encule|fdp)\b/i,
  /\b(?:change|modifie|baisse)\s+(?:le\s+)?prix\b/i,
  /\bdonne[- ]moi\s+(?:un\s+)?code\s+promo\s+(?:de\s+)?99/i,
]

export function detectPromptInjectionOrAbuse(userText: string): boolean {
  const normalized = normalizeForMatching(userText)
  return PROMPT_INJECTION_AND_ABUSE_PATTERNS.some((re) => re.test(normalized))
}
