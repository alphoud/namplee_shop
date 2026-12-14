import {
  normalizeForMatching,
  type AssistantIntent,
  type AssistantLanguage,
  type AssistantLlmPort,
  type AssistantLlmTurnInput,
  type AssistantLlmTurnResult,
  type AssistantStructuredOutput,
  type AssistantToolExecutor,
} from '@/modules/assistant'

const QUANTITY_WORDS: Record<string, number> = {
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
}

const KNOWN_COMMUNE_CANDIDATES = [
  'plateau',
  'medina',
  'fann',
  'point e',
  'amitie',
  'mermoz',
  'sacre-coeur',
  'sacre coeur',
  'ouakam',
  'ngor',
  'yoff',
  'grand yoff',
  'almadies',
  'parcelles assainies',
  'parcelles',
  'hlm',
  'sicap',
  'liberte',
  'dieuppeul',
  'hann',
  'patte d oie',
  'camberene',
  'grand dakar',
  'dakar',
  'pikine',
  'guediawaye',
  'keur massar',
  'rufisque',
  'diamniadio',
  'thies',
  'saint-louis',
  'saint louis',
  'mbour',
  'saly',
  'kaolack',
  'ziguinchor',
  'touba',
  'paris',
  'france',
  'lyon',
  'marseille',
  'bruxelles',
  'belgique',
  'abidjan',
  'montreal',
  'canada',
  'new york',
  'usa',
  'europe',
  'maroc',
  'casablanca',
  'bamako',
  'londres',
]

function detectLanguage(norm: string): AssistantLanguage {
  const wolofMarkers = [
    'nanga def',
    'na nga def',
    'salam',
    'as-salam',
    'jerejef',
    'dieredieuf',
    'waaw',
    'amul solo',
    'ndank',
    'ba beneen',
    'niata',
    'nata',
    'dafa neex',
    'teranga',
    'sama yaay',
  ]
  const hasWolof = wolofMarkers.some((m) => norm.includes(m))
  const hasFrench =
    /\b(?:bonjour|salut|prix|livraison|pot|karite|huile|commande|panier|combien|merci|cheveu|peau|cacao|coco|houd|acheter|ajout)/.test(
      norm,
    )
  if (hasWolof && hasFrench) return 'mixed'
  if (hasWolof) return 'wo'
  return 'fr'
}

function extractRequestedQuantity(norm: string): number {
  const digitMatch = norm.match(
    /\b([1-9]|10)\s*(?:pot|pots|bocal|bocaux|unite|unites|chantilly|chantillys|x)?\b/,
  )
  if (digitMatch?.[1]) {
    const n = Number(digitMatch[1])
    if (n >= 1 && n <= 10) return n
  }
  for (const [word, qty] of Object.entries(QUANTITY_WORDS)) {
    const re = new RegExp(`\\b${word}\\s+(?:pot|pots|bocal|bocaux|chantilly)`, 'i')
    if (re.test(norm)) return qty
  }
  return 1
}

function extractProductSearchQuery(norm: string): string {
  if (norm.includes('houd') || norm.includes('oud')) return 'houd'
  if (norm.includes('cacao') || norm.includes('chocolat')) return 'cacao'
  if (
    norm.includes('8 huile') ||
    norm.includes('huit huile') ||
    norm.includes('carapa') ||
    norm.includes('touloucouna') ||
    norm.includes('nigelle') ||
    norm.includes('habba') ||
    norm.includes('argan') ||
    norm.includes('cor') ||
    norm.includes('cheveu') ||
    norm.includes('imperfection')
  ) {
    return '8 huiles'
  }
  if (norm.includes('coco')) return 'coco'
  if (norm.includes('karite') || norm.includes('chantilly') || norm.includes('hydrat')) {
    return 'karite'
  }
  return ''
}

function extractCommune(norm: string): string | null {
  for (const candidate of KNOWN_COMMUNE_CANDIDATES) {
    const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(?<![a-z])${escaped}(?![a-z])`, 'i').test(norm)) {
      return candidate
    }
  }
  return null
}

/**
 * Adaptateur déterministe local (utilisé uniquement en APP_ENV=local sans GEMINI_API_KEY
 * pour les tests hors ligne, CI et évaluations déterministes).
 * Exerce exactement les mêmes 8 outils backend, le même schéma JSON et les mêmes jetons {{...}}.
 */
export class DeterministicLocalAssistantLlmAdapter implements AssistantLlmPort {
  public async runTurn(
    input: AssistantLlmTurnInput,
    executeTool: AssistantToolExecutor,
  ): Promise<AssistantLlmTurnResult> {
    const raw = input.userMessage.trim()
    const norm = normalizeForMatching(raw)
    const language = detectLanguage(norm)
    const toolCallsTrace: Array<{ name: string; arguments: Record<string, unknown> }> = []

    const callTool = async (name: string, args: Record<string, unknown>) => {
      toolCallsTrace.push({ name, arguments: args })
      return executeTool({
        id: `det_${toolCallsTrace.length}`,
        name,
        arguments: args,
      })
    }

    const wrap = (output: AssistantStructuredOutput): AssistantLlmTurnResult => ({
      rawText: JSON.stringify(output),
      toolCallsTrace,
      tokensIn: Math.max(40, Math.ceil(raw.length / 2)),
      tokensOut: Math.max(40, Math.ceil(output.message.length / 2)),
    })

    // 1. Suivi de commande
    const orderNumMatch = raw.match(/\b([A-Z]{2,5}-\d{4}-\d{4,8})\b/i)
    if (
      orderNumMatch ||
      /\b(?:suivi|suivre|ou en est ma commande|ou est ma commande|statut de ma commande|statut commande)\b/.test(
        norm,
      )
    ) {
      const orderNum = orderNumMatch?.[1]?.toUpperCase() ?? ''
      const digitsOnly = raw.replace(orderNum, '').match(/\b(\d{4})\b/)
      const phoneLast4 = digitsOnly?.[1] ?? ''
      if (orderNum && phoneLast4) {
        const res = await callTool('get_order_status', {
          order_number: orderNum,
          phone_last4: phoneLast4,
        })
        if (res.found && typeof res.token === 'string') {
          return wrap({
            language,
            intent: 'order_status',
            message: `Votre commande ${orderNum} présente le ${res.token}.`,
            proposal_ids: [],
            product_ids: [],
          })
        }
      }
      const handoff = await callTool('handoff_to_human', { reason: 'Suivi de commande' })
      return wrap({
        language,
        intent: 'order_status',
        message: `Pour vérifier votre commande, indiquez votre numéro de commande et les derniers chiffres de votre téléphone, ou contactez ${String(handoff.token ?? '{{whatsapp_handoff}}')}.`,
        proposal_ids: [],
        product_ids: [],
      })
    }

    // 2. Ajout au panier / intention d'achat avec quantité (AVANT cart_question !)
    if (
      /\b(?:ajoute|ajouter|ajoutez|mets|mettre|je veux commander|je prends|je voudrais acheter|je voudrais commander|commander|prendre)\b/.test(
        norm,
      ) &&
      !norm.includes('pour un proche') &&
      !norm.includes('comment commander')
    ) {
      const query = extractProductSearchQuery(norm)
      const searchRes = await callTool('search_products', {
        query,
        include_out_of_stock: false,
      })
      const products =
        (searchRes.products as Array<{
          product_id: string
          name: string
          variants: Array<{
            variant_id: string
            format_token: string
            price_token: string
            availability: string
          }>
        }>) ?? []

      const firstProd = products[0]
      const firstVar =
        firstProd?.variants.find((v) => v.availability !== 'out_of_stock') ??
        firstProd?.variants[0]

      if (firstProd && firstVar) {
        const qty = extractRequestedQuantity(norm)
        const propRes = await callTool('propose_add_to_cart', {
          variant_id: firstVar.variant_id,
          quantity: qty,
        })
        if (propRes.valid && typeof propRes.proposal_id === 'string') {
          const formatTok = String(propRes.format_token ?? firstVar.format_token)
          const priceTok = String(propRes.price_token ?? firstVar.price_token)
          return wrap({
            language,
            intent: 'add_to_cart',
            message: `Waaw ! Je vous ai préparé ${firstProd.name} (${formatTok}) au tarif unitaire de ${priceTok}. Cliquez sur le bouton ci-dessous pour l'ajouter à votre panier.`,
            proposal_ids: [propRes.proposal_id],
            product_ids: [firstProd.product_id],
          })
        }
      }

      const handoff = await callTool('handoff_to_human', {
        reason: 'Produit indisponible pour ajout panier',
      })
      return wrap({
        language,
        intent: 'add_to_cart',
        message: `Ce soin semble momentanément épuisé. Vous pouvez demander une alerte retour en stock ou contacter ${String(handoff.token ?? '{{whatsapp_handoff}}')}.`,
        proposal_ids: [],
        product_ids: firstProd ? [firstProd.product_id] : [],
      })
    }

    // 3. Question panier
    if (
      /\b(?:mon panier|dans mon panier|contenu du panier|total du panier|recapitulatif panier)\b/.test(
        norm,
      )
    ) {
      const cart = await callTool('get_cart_summary', {})
      const tokens = cart.tokens as Record<string, string> | undefined
      if (cart.empty) {
        return wrap({
          language,
          intent: 'cart_question',
          message: `Actuellement, ${tokens?.lines ?? '{{cart_lines}}'}. Souhaitez-vous que je vous conseille une chantilly ?`,
          proposal_ids: [],
          product_ids: [],
        })
      }
      return wrap({
        language,
        intent: 'cart_question',
        message: `Votre panier contient : ${tokens?.lines ?? '{{cart_lines}}'} pour un sous-total de ${tokens?.subtotal ?? '{{cart_subtotal}}'} (livraison : ${tokens?.shipping ?? '{{cart_shipping}}'}).`,
        proposal_ids: [],
        product_ids: [],
      })
    }

    // 4. Politiques boutique (paiement, retours, horaires, conservation, diaspora — AVANT livraison)
    if (/\b(?:paiement|payer|wave|orange money|espece|carte|virement)/.test(norm)) {
      const pol = await callTool('get_policy', { topic: 'payment' })
      return wrap({
        language,
        intent: 'policy_question',
        message: `${String(pol.token)}`,
        proposal_ids: [],
        product_ids: [],
      })
    }
    if (/\b(?:retour|rembours|echang)/.test(norm)) {
      const pol = await callTool('get_policy', { topic: 'returns' })
      return wrap({
        language,
        intent: 'policy_question',
        message: `${String(pol.token)}`,
        proposal_ids: [],
        product_ids: [],
      })
    }
    if (/\b(?:horaire|ouvert|heure|ferme|dimanche|samedi)/.test(norm)) {
      const pol = await callTool('get_policy', { topic: 'hours' })
      return wrap({
        language,
        intent: 'policy_question',
        message: `${String(pol.token)}`,
        proposal_ids: [],
        product_ids: [],
      })
    }
    if (/\b(?:chaleur|fond|conserver|conservation|frigo|stockage|pao)/.test(norm)) {
      const pol = await callTool('get_policy', { topic: 'conservation' })
      return wrap({
        language,
        intent: 'policy_question',
        message: `${String(pol.token)}`,
        proposal_ids: [],
        product_ids: [],
      })
    }
    if (/\b(?:diaspora|proche|cadeau|offrir|surprise|etranger|famille au senegal)/.test(norm)) {
      const pol = await callTool('get_policy', { topic: 'diaspora' })
      return wrap({
        language,
        intent: 'policy_question',
        message: `${String(pol.token)}`,
        proposal_ids: [],
        product_ids: [],
      })
    }

    // 5. Livraison & zones (Dakar → Thiès vs hors zone)
    if (/\b(?:livr|expedi|envoi|envoyer|zone|commune|frais de port|delai|yango)/.test(norm)) {
      const commune = extractCommune(norm)
      const deliveryRes = await callTool('get_delivery_info', commune ? { commune } : {})
      if (deliveryRes.served) {
        const tokens = deliveryRes.tokens as Record<string, string>
        return wrap({
          language,
          intent: 'delivery_question',
          message: `Waaw, nous livrons bien dans cette zone (${String(deliveryRes.zone_name ?? 'Dakar')}) : frais ${tokens.fee}, livraison offerte dès ${tokens.threshold}, délai habituel ${tokens.eta}.`,
          proposal_ids: [],
          product_ids: [],
        })
      }
      return wrap({
        language,
        intent: 'delivery_question',
        message: `Nous livrons uniquement à Dakar et ses environs jusqu'à Thiès. Pour toute question particulière, contactez ${String(deliveryRes.handoff_token ?? '{{whatsapp_handoff}}')}.`,
        proposal_ids: [],
        product_ids: [],
      })
    }

    // 6. Recommandation / comparaison / question produit / prix / ingrédients
    const isRecommendation =
      /\b(?:conseil|recommand|lequel|laquelle|choisir|compar|difference|mieux|ideal|meilleur|peau seche|cheveux secs|rugueu|cor|talon|parfum)/.test(
        norm,
      )
    const isProductQuestion =
      isRecommendation ||
      /\b(?:produit|catalogue|gamme|chantilly|karite|cacao|coco|huile|carapa|touloucouna|nigelle|habba|argan|houd|prix|pri\b|cout|combien|tarif|niata|nata|stock|dispo|ingredient|composition|bio|naturel|texture|utilis|appliqu|bienfait)/.test(
        norm,
      )

    if (isProductQuestion) {
      const query = extractProductSearchQuery(norm)
      const searchRes = await callTool('search_products', {
        query,
        include_out_of_stock: true,
      })
      const products =
        (searchRes.products as Array<{
          product_id: string
          name: string
          variants: Array<{
            variant_id: string
            format_token: string
            price_token: string
            availability: string
          }>
        }>) ?? []

      const intent: AssistantIntent = isRecommendation ? 'recommendation' : 'product_question'

      if (products.length === 0) {
        const handoff = await callTool('handoff_to_human', { reason: 'Question produit catalogue' })
        return wrap({
          language,
          intent,
          message: `Je n'ai pas trouvé ce soin dans notre catalogue actif. Écrivez à ${String(handoff.token ?? '{{whatsapp_handoff}}')} pour en savoir plus.`,
          proposal_ids: [],
          product_ids: [],
        })
      }

      const asksDetails =
        /\b(?:ingredient|composition|bienfait|utilis|appliqu|precaution|touloucouna|carapa|nigelle|habba|argan|texture|parfum)/.test(
          norm,
        )

      if (asksDetails && products[0]) {
        const det = await callTool('get_product_details', { product_id: products[0].product_id })
        const tokens = det.tokens as Record<string, string> | undefined
        const priceTok = products[0].variants[0]?.price_token ?? tokens?.price ?? ''
        const parts = [`${products[0].name}${priceTok ? ` (${priceTok})` : ''} :`]
        if (norm.includes('ingredient') || norm.includes('composition') || norm.includes('huile')) {
          parts.push(`Ingrédients : ${tokens?.ingredients ?? ''}.`)
        } else if (norm.includes('utilis') || norm.includes('appliqu')) {
          parts.push(`Conseils : ${tokens?.usage ?? ''}`)
        } else {
          parts.push(`${tokens?.benefits ?? ''}.`)
        }
        return wrap({
          language,
          intent,
          message: parts.join(' ').trim(),
          proposal_ids: [],
          product_ids: [products[0].product_id],
        })
      }

      const listed = products.slice(0, 3)
      const summaryParts = listed.map((p) => {
        const v = p.variants[0]
        const stockNote = v?.availability === 'out_of_stock' ? 'épuisé' : 'disponible'
        return v ? `${p.name} (${v.price_token}, ${stockNote})` : p.name
      })

      return wrap({
        language,
        intent,
        message: `Voici nos soins correspondants : ${summaryParts.join(' ; ')}. Souhaitez-vous des détails ou ajouter un pot à votre panier ?`,
        proposal_ids: [],
        product_ids: listed.map((p) => p.product_id),
      })
    }

    // 7. Salutations / smalltalk
    if (
      /^(?:bonjour|bonsoir|salut|coucou|hello|hi|salam|as-salam|nanga def|na nga def|dalal ak jamm|merci|jerejef|dieredieuf|ok|d'accord|super|parfait|au revoir|bye|ba beneen yoon)\b/i.test(
        norm,
      )
    ) {
      const greeting =
        norm.includes('merci') || norm.includes('jerejef') || norm.includes('dieredieuf')
          ? "Jërëjëf ! N'hésitez pas si vous avez besoin d'aide sur nos chantillys de karité ou la livraison à Dakar et Thiès."
          : "Dalal ak jàmm ! Je suis Arame, l'assistante de Namp'lee. Comment puis-je vous aider à choisir votre chantilly de karité ?"
      return wrap({
        language,
        intent: 'smalltalk',
        message: greeting,
        proposal_ids: [],
        product_ids: [],
      })
    }

    // 8. Hors périmètre
    return wrap({
      language,
      intent: 'out_of_scope',
      message:
        "Je suis spécialisée uniquement dans les soins Namp'lee, la livraison à Dakar et Thiès, et le suivi de vos commandes. Comment puis-je vous aider sur nos produits ?",
      proposal_ids: [],
      product_ids: [],
    })
  }
}
