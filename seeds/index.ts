import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { getPayload, type Payload } from 'payload'
import { Pool } from 'pg'
import { inventoryLevels } from '../src/adapters/db/drizzle/schema'

const INGREDIENTS_SEED = [
  {
    inci_name: 'Butyrospermum Parkii Butter',
    common_name: 'Beurre de karité',
    local_names: 'karité',
    role: 'Nourrit, protège et assouplit la peau et les cheveux.',
    organic_certified: false,
  },
  {
    inci_name: 'Theobroma Cacao Seed Butter',
    common_name: 'Beurre de cacao brut',
    local_names: '',
    role: 'Apporte une hydratation riche et une texture fondante.',
    organic_certified: false,
  },
  {
    inci_name: 'Cocos Nucifera Oil',
    common_name: 'Huile de coco vierge pressée à froid',
    local_names: '',
    role: 'Adoucit la peau et nourrit les pointes sèches.',
    organic_certified: false,
  },
  {
    inci_name: 'Argania Spinosa Kernel Oil',
    common_name: "Huile d'argan (Maroc)",
    local_names: '',
    role: 'Contribue à la souplesse et à la brillance.',
    organic_certified: false,
  },
  {
    inci_name: 'Nigella Sativa Seed Oil',
    common_name: 'Huile de nigelle',
    local_names: 'habba sawda, ab-batoussawda',
    role: 'Aide à apaiser et entretenir les peaux à imperfections.',
    organic_certified: false,
  },
  {
    inci_name: 'Carapa Procera Seed Oil',
    common_name: 'Huile de carapa',
    local_names: 'touloucouna',
    role: 'Huile traditionnelle ouest-africaine idéale pour les zones sèches et rugueuses.',
    organic_certified: false,
  },
  {
    inci_name: 'Parfum',
    common_name: 'Parfum (houd)',
    local_names: 'houd',
    role: 'Parfume délicatement la peau.',
    organic_certified: false,
  },
] as const

const DELIVERY_ZONES_SEED = [
  {
    code: 'DKR',
    name: 'Dakar ville',
    communes: [
      'Plateau',
      'Médina',
      'Fann–Point E–Amitié',
      'Gueule Tapée–Fass–Colobane',
      'Grand Dakar',
      'Biscuiterie',
      'HLM',
      'Hann Bel-Air',
      'Dieuppeul–Derklé',
      'Sicap Liberté',
      'Mermoz–Sacré-Cœur',
      'Ouakam',
      'Ngor',
      'Yoff',
      'Grand Yoff',
      "Patte d'Oie",
      'Parcelles Assainies',
      'Cambérène',
    ].map((name) => ({ name })),
    fee_xof: 1000,
    free_shipping_threshold_xof: 10000,
    eta_min_hours: 24,
    eta_max_hours: 48,
    active: true,
    position: 1,
  },
  {
    code: 'BAN',
    name: 'Banlieue (Pikine, Guédiawaye, Keur Massar)',
    communes: ['Pikine', 'Guédiawaye', 'Keur Massar'].map((name) => ({ name })),
    fee_xof: null,
    free_shipping_threshold_xof: null,
    eta_min_hours: null,
    eta_max_hours: null,
    active: false,
    position: 2,
  },
  {
    code: 'RUF',
    name: 'Rufisque & Diamniadio',
    communes: ['Rufisque', 'Bargny', 'Diamniadio', 'Sébikotane', 'Sangalkam', 'Bambilor'].map(
      (name) => ({ name }),
    ),
    fee_xof: null,
    free_shipping_threshold_xof: null,
    eta_min_hours: null,
    eta_max_hours: null,
    active: false,
    position: 3,
  },
  {
    code: 'THS',
    name: 'Thiès',
    communes: ['Thiès ville', 'Pout'].map((name) => ({ name })),
    fee_xof: null,
    free_shipping_threshold_xof: null,
    eta_min_hours: null,
    eta_max_hours: null,
    active: false,
    position: 4,
  },
] as const

const MESSAGE_TEMPLATES_SEED = [
  {
    key: 'order.received',
    channel: 'email',
    locale: 'fr',
    subject: "Namp'lee — Confirmation de votre commande {{order_number}}",
    body: 'Jërëjëf {{buyer_first_name}} ! Nous avons bien reçu votre commande {{order_number}} ({{total}}). Dernière étape : confirmez-la ici {{confirm_url}} ou envoyez-nous « CONFIRMER {{code}} » sur WhatsApp. Sans confirmation sous 24 h, elle sera annulée.',
  },
  {
    key: 'order.confirmation_request',
    channel: 'whatsapp',
    locale: 'fr',
    subject: null,
    body: "Bonjour {{buyer_first_name}}, c'est Namp'lee. Pouvez-vous confirmer votre commande {{order_number}} ({{total}}) ? Répondez simplement « Waaw ».",
  },
  {
    key: 'order.recipient_call_script',
    channel: 'whatsapp',
    locale: 'fr',
    subject: null,
    body: "Bonjour {{recipient_first_name}}, ici Namp'lee. Un proche vous a fait une commande. Quand et où pouvons-nous vous livrer ?",
  },
  {
    key: 'order.confirmed',
    channel: 'email',
    locale: 'fr',
    subject: "Namp'lee — Commande {{order_number}} confirmée",
    body: 'Votre commande {{order_number}} est confirmée. Nous la préparons ndank ndank, avec soin.',
  },
  {
    key: 'order.out_for_delivery',
    channel: 'email',
    locale: 'fr',
    subject: "Namp'lee — Votre commande {{order_number}} est en route",
    body: 'Votre commande {{order_number}} est en route avec {{courier_first_name}} ({{courier_phone}}).',
  },
  {
    key: 'order.delivered',
    channel: 'email',
    locale: 'fr',
    subject: "Namp'lee — Commande {{order_number}} livrée",
    body: 'Livré ! Jërëjëf pour votre confiance. Ba beneen yoon !',
  },
  {
    key: 'order.cancelled',
    channel: 'email',
    locale: 'fr',
    subject: "Namp'lee — Commande {{order_number}} annulée",
    body: 'Votre commande {{order_number}} a été annulée. Une question ? Écrivez-nous sur WhatsApp : {{shop_whatsapp}}.',
  },
  {
    key: 'back_in_stock',
    channel: 'email',
    locale: 'fr',
    subject: "Namp'lee — {{product_name}} est de retour",
    body: 'Bonne nouvelle : {{product_name}} est de retour en boutique !',
  },
] as const

const KB_ARTICLES_SEED = [
  {
    key: 'livraison',
    title: 'Livraison',
    body: 'Livraison à Dakar ville en 24 à 48 h pour 1 000 F CFA, offerte dès 10 000 F CFA de commande.',
  },
  {
    key: 'zones',
    title: 'Zones desservies',
    body: "Nous livrons à Dakar et ses environs jusqu'à Thiès (selon les zones actives). Aucune expédition internationale, mais vous pouvez commander depuis l'étranger pour un proche au Sénégal.",
  },
  {
    key: 'paiement',
    title: 'Modes de paiement',
    body: 'Paiement à la livraison (espèces, Wave ou Orange Money au livreur) ou règlement préalable convenu avec notre équipe.',
  },
  {
    key: 'retours',
    title: 'Retours',
    body: 'Retours acceptés sous 7 jours si le produit est non ouvert et dans son état d’origine.',
  },
  {
    key: 'confirmation',
    title: 'Confirmation de commande',
    body: 'Chaque commande en ligne doit être confirmée sous 24 h par lien ou sur WhatsApp avant préparation et expédition.',
  },
  {
    key: 'horaires',
    title: 'Horaires',
    body: 'Notre atelier et notre service client sont ouverts du lundi au samedi, de 8 h à 20 h.',
  },
  {
    key: 'contact',
    title: 'Contact',
    body: 'Vous pouvez nous joindre sur WhatsApp au +221 76 021 00 00 ou au +221 78 192 71 71.',
  },
  {
    key: 'conservation',
    title: 'Conservation',
    body: 'Conserver le pot bien fermé à l’abri de la lumière et de la forte chaleur. Le beurre de karité fouetté peut naturellement se ramollir par forte température.',
  },
] as const

async function upsertIngredient(
  payload: Payload,
  item: (typeof INGREDIENTS_SEED)[number],
): Promise<string> {
  const existing = await payload.find({
    collection: 'ingredients',
    where: { inci_name: { equals: item.inci_name } },
    limit: 1,
    overrideAccess: true,
  })
  if (existing.docs[0]) {
    return String(existing.docs[0].id)
  }
  const created = await payload.create({
    collection: 'ingredients',
    locale: 'fr',
    data: {
      inci_name: item.inci_name,
      common_name: item.common_name,
      local_names: item.local_names || undefined,
      role: item.role,
      organic_certified: item.organic_certified,
    },
    overrideAccess: true,
  })
  return String(created.id)
}

async function runSeed(): Promise<void> {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('DATABASE_URL est obligatoire pour db:seed')
  }

  const { default: payloadConfig } = await import('../payload.config')
  const payload = await getPayload({ config: payloadConfig })
  const pool = new Pool({ connectionString })
  const commerceDb = drizzle(pool)

  try {
    console.log('[db:seed] 1/6 — Ingrédients (Annexe C.2)...')
    const ingMap = new Map<string, string>()
    for (const ing of INGREDIENTS_SEED) {
      const id = await upsertIngredient(payload, ing)
      ingMap.set(ing.inci_name, id)
    }

    console.log('[db:seed] 2/6 — Produits & variantes en brouillon (Annexe C.1)...')
    const productsSeed = [
      {
        code: 'CKC',
        slug: 'chantilly-karite-cacao-coco',
        name: 'Chantilly de karité, cacao & coco',
        tagline: 'Karité fouetté, beurre de cacao brut et coco vierge.',
        short_description:
          "Pur karité fouetté et allégé, mélangé à du beurre de cacao brut et à de l'huile de coco vierge pressée à froid.",
        description:
          "Pur karité fouetté et allégé, mélangé à du beurre de cacao brut et à de l'huile de coco vierge pressée à froid. Une chantilly fondante pour bien hydrater la peau.",
        for_whom: ['corps', 'toute_la_famille'],
        needs: ['hydratation', 'nutrition'],
        benefits: [
          { text: 'Hydrate intensément la peau' },
          { text: 'Texture fouettée, légère et fondante' },
        ],
        key_ingredients: [
          ingMap.get('Butyrospermum Parkii Butter'),
          ingMap.get('Theobroma Cacao Seed Butter'),
          ingMap.get('Cocos Nucifera Oil'),
        ].filter((id): id is string => Boolean(id)),
        composition: [
          ingMap.get('Butyrospermum Parkii Butter'),
          ingMap.get('Theobroma Cacao Seed Butter'),
          ingMap.get('Cocos Nucifera Oil'),
        ].filter((id): id is string => Boolean(id)),
        composition_complete: false,
        is_new: false,
        merch_position: 10,
        variant: {
          sku: 'NMP-CKC-001',
          format_label: 'Pot',
          packaging: 'bocal_verre',
          price_xof: 6000,
        },
      },
      {
        code: 'K8H',
        slug: 'chantilly-karite-8-huiles',
        name: 'Chantilly de karité aux 8 huiles',
        tagline: 'Karité fouetté enrichi de 8 huiles végétales.',
        short_description:
          'Pur karité fouetté enrichi de 8 huiles végétales dont coco vierge, argan, nigelle (habba sawda) et carapa (touloucouna).',
        description:
          "Pur karité fouetté et allégé, mélangé à 8 huiles végétales dont l'huile de coco vierge pressée à froid, l'huile d'argan du Maroc, l'huile de nigelle (habba sawda) et l'huile de carapa (touloucouna). Pour le corps et les cheveux de toute la famille.",
        for_whom: ['corps', 'cheveux', 'mains_pieds', 'toute_la_famille'],
        needs: ['hydratation', 'peaux_rugueuses', 'imperfections', 'cheveux_secs'],
        benefits: [
          { text: 'Hydrate en profondeur la peau et les cheveux' },
          { text: 'Aide à adoucir les zones rugueuses comme les cors et les talons' },
          { text: "Aide à atténuer l'apparence des petites imperfections de la peau" },
        ],
        key_ingredients: [
          ingMap.get('Butyrospermum Parkii Butter'),
          ingMap.get('Carapa Procera Seed Oil'),
          ingMap.get('Nigella Sativa Seed Oil'),
          ingMap.get('Argania Spinosa Kernel Oil'),
          ingMap.get('Cocos Nucifera Oil'),
        ].filter((id): id is string => Boolean(id)),
        composition: [
          ingMap.get('Butyrospermum Parkii Butter'),
          ingMap.get('Cocos Nucifera Oil'),
          ingMap.get('Argania Spinosa Kernel Oil'),
          ingMap.get('Nigella Sativa Seed Oil'),
          ingMap.get('Carapa Procera Seed Oil'),
        ].filter((id): id is string => Boolean(id)),
        composition_complete: false,
        is_new: false,
        merch_position: 20,
        variant: {
          sku: 'NMP-K8H-001',
          format_label: 'Pot',
          packaging: 'pot_plastique',
          price_xof: 5000,
        },
      },
      {
        code: 'KHD',
        slug: 'chantilly-karite-houd-8-huiles',
        name: 'Chantilly de karité parfumée au houd, enrichie aux 8 huiles',
        tagline: 'La chantilly aux 8 huiles, parfumée au houd.',
        short_description:
          'Notre chantilly de karité enrichie aux 8 huiles — carapa (touloucouna), argan, nigelle (habba sawda), coco… — sublimée par un parfum de houd.',
        description:
          'Notre chantilly de karité enrichie aux 8 huiles — carapa (touloucouna), argan, nigelle (habba sawda), coco… — sublimée par un parfum de houd.',
        for_whom: ['corps', 'toute_la_famille'],
        needs: ['hydratation', 'parfum'],
        benefits: [],
        key_ingredients: [
          ingMap.get('Butyrospermum Parkii Butter'),
          ingMap.get('Carapa Procera Seed Oil'),
          ingMap.get('Argania Spinosa Kernel Oil'),
          ingMap.get('Nigella Sativa Seed Oil'),
          ingMap.get('Cocos Nucifera Oil'),
          ingMap.get('Parfum'),
        ].filter((id): id is string => Boolean(id)),
        composition: [
          ingMap.get('Butyrospermum Parkii Butter'),
          ingMap.get('Carapa Procera Seed Oil'),
          ingMap.get('Argania Spinosa Kernel Oil'),
          ingMap.get('Nigella Sativa Seed Oil'),
          ingMap.get('Cocos Nucifera Oil'),
          ingMap.get('Parfum'),
        ].filter((id): id is string => Boolean(id)),
        composition_complete: false,
        is_new: true,
        merch_position: 30,
        variant: null, // Prix et format [À CONFIRMER] (D2)
      },
      {
        code: 'HCV',
        slug: 'huile-de-coco-vierge',
        name: 'Huile de coco vierge',
        tagline: '100 % pure, pressée à froid.',
        short_description: 'Huile de coco vierge non raffinée pour la peau et les cheveux.',
        description:
          "100 % pure, non raffinée. Idéale pour l'hydratation intense de la peau et des cheveux.",
        for_whom: ['corps', 'cheveux', 'toute_la_famille'],
        needs: ['hydratation', 'cheveux_secs'],
        benefits: [],
        key_ingredients: [ingMap.get('Cocos Nucifera Oil')].filter((id): id is string =>
          Boolean(id),
        ),
        composition: [ingMap.get('Cocos Nucifera Oil')].filter((id): id is string => Boolean(id)),
        composition_complete: false,
        is_new: false,
        merch_position: 40,
        variant: {
          sku: 'NMP-HCV-001',
          format_label: 'Flacon',
          packaging: 'autre',
          price_xof: 5000,
        },
      },
    ] as const

    for (const p of productsSeed) {
      const existingProd = await payload.find({
        collection: 'products',
        where: { slug: { equals: p.slug } },
        limit: 1,
        overrideAccess: true,
      })

      let productId: string
      if (existingProd.docs[0]) {
        productId = String(existingProd.docs[0].id)
      } else {
        const createdProd = await payload.create({
          collection: 'products',
          locale: 'fr',
          data: {
            code: p.code,
            slug: p.slug,
            status: 'draft',
            name: p.name,
            tagline: p.tagline,
            short_description: p.short_description,
            description: p.description,
            for_whom: [...p.for_whom],
            needs: [...p.needs],
            benefits: p.benefits.map((b) => ({ text: b.text })),
            key_ingredients: [...p.key_ingredients],
            composition: [...p.composition],
            composition_complete: p.composition_complete,
            is_new: p.is_new,
            merch_position: p.merch_position,
            made_in: 'Fait à la main à Dakar',
          },
          overrideAccess: true,
        })
        productId = String(createdProd.id)
      }

      if (p.variant) {
        const existingVar = await payload.find({
          collection: 'product_variants',
          where: { sku: { equals: p.variant.sku } },
          limit: 1,
          overrideAccess: true,
        })
        let variantId: string
        if (existingVar.docs[0]) {
          variantId = String(existingVar.docs[0].id)
        } else {
          const createdVar = await payload.create({
            collection: 'product_variants',
            locale: 'fr',
            data: {
              product: productId,
              sku: p.variant.sku,
              format_label: p.variant.format_label,
              packaging: p.variant.packaging,
              unit: 'g',
              price_xof: p.variant.price_xof,
              is_default: true,
              position: 0,
              status: 'active',
            },
            overrideAccess: true,
          })
          variantId = String(createdVar.id)
        }

        // Assure la présence idempotente du niveau d'inventaire dans commerce.inventory_levels
        await commerceDb
          .insert(inventoryLevels)
          .values({
            variantId,
            sku: p.variant.sku,
            onHand: 0,
            reserved: 0,
            version: 0,
          })
          .onConflictDoNothing({ target: inventoryLevels.variantId })
      }
    }

    console.log('[db:seed] 3/6 — Zones de livraison & prestataires (Annexe C.3)...')
    for (const zone of DELIVERY_ZONES_SEED) {
      const existing = await payload.find({
        collection: 'delivery_zones',
        where: { code: { equals: zone.code } },
        limit: 1,
        overrideAccess: true,
      })
      if (!existing.docs[0]) {
        await payload.create({
          collection: 'delivery_zones',
          locale: 'fr',
          data: {
            code: zone.code,
            name: zone.name,
            communes: [...zone.communes],
            fee_xof: zone.fee_xof ?? undefined,
            free_shipping_threshold_xof: zone.free_shipping_threshold_xof ?? undefined,
            eta_min_hours: zone.eta_min_hours ?? undefined,
            eta_max_hours: zone.eta_max_hours ?? undefined,
            active: zone.active,
            position: zone.position,
          },
          overrideAccess: true,
        })
      }
    }

    const existingYango = await payload.find({
      collection: 'delivery_providers',
      where: { code: { equals: 'yango' } },
      limit: 1,
      overrideAccess: true,
    })
    if (!existingYango.docs[0]) {
      await payload.create({
        collection: 'delivery_providers',
        data: { code: 'yango', name: 'Yango Delivery', mode: 'manual', active: true },
        overrideAccess: true,
      })
    }

    console.log('[db:seed] 4/6 — Modèles de messages (Annexe D)...')
    for (const tpl of MESSAGE_TEMPLATES_SEED) {
      const existing = await payload.find({
        collection: 'message_templates',
        where: {
          and: [
            { key: { equals: tpl.key } },
            { channel: { equals: tpl.channel } },
            { locale: { equals: tpl.locale } },
          ],
        },
        limit: 1,
        overrideAccess: true,
      })
      if (!existing.docs[0]) {
        await payload.create({
          collection: 'message_templates',
          data: {
            key: tpl.key,
            channel: tpl.channel,
            locale: tpl.locale,
            subject: tpl.subject ?? undefined,
            body: tpl.body,
            approval_status: 'not_required',
          },
          overrideAccess: true,
        })
      }
    }

    console.log('[db:seed] 5/6 — Base de connaissances (kb_articles)...')
    for (const kb of KB_ARTICLES_SEED) {
      const existing = await payload.find({
        collection: 'kb_articles',
        where: { key: { equals: kb.key } },
        limit: 1,
        overrideAccess: true,
      })
      if (!existing.docs[0]) {
        await payload.create({
          collection: 'kb_articles',
          locale: 'fr',
          data: {
            key: kb.key,
            title: kb.title,
            body: kb.body,
            status: 'active',
          },
          overrideAccess: true,
        })
      }
    }

    console.log('[db:seed] 6/6 — Globals business_profile & shop_settings (Annexe C.4)...')
    await payload.updateGlobal({
      slug: 'business_profile',
      locale: 'fr',
      data: {
        legal_status: 'individual_unregistered',
        trade_name: "Namp'lee",
        responsible_person_name: 'À confirmer',
        city: 'Dakar',
        country: 'SN',
        phones: [{ phone_e164: '+221760210000' }, { phone_e164: '+221781927171' }],
        tax_regime: 'none',
        vat_registered: false,
        vat_rate_bps: 1800,
        prices_include_tax: true,
        hosting_mention: 'Hébergement en cours de configuration (Union européenne).',
      },
      overrideAccess: true,
    })

    await payload.updateGlobal({
      slug: 'shop_settings',
      locale: 'fr',
      data: {
        display_name: "Namp'lee",
        whatsapp_numbers: [
          { e164: '+221760210000', label: 'WhatsApp 1', primary: true },
          { e164: '+221781927171', label: 'WhatsApp 2', primary: false },
        ],
        opening_hours: 'Lundi–samedi, 8 h–20 h',
        confirmation_window_hours: 24,
        max_unconfirmed_orders_per_phone: 2,
        reputation_incident_threshold: 2,
        max_qty_per_line: 10,
        max_items_per_order: 20,
        low_stock_default_threshold: 5,
        order_number_prefix: 'NMP',
        pickup_enabled: false,
        assistant_enabled: false,
        assistant_persona_name: 'Arame',
        ai_daily_token_budget: 500000,
        back_in_stock_enabled: true,
        maintenance_mode: false,
      },
      overrideAccess: true,
    })

    console.log('[db:seed] 7/7 — Articles initiaux du journal éditorial (Phase 5)...')
    const journalSeed = [
      {
        slug: 'le-karite-fouette-a-la-main-a-dakar',
        title: 'Pourquoi nous fouettons notre beurre de karité à froid à Dakar',
        excerpt:
          'Du beurre brut non raffiné à la texture chantilly aérienne : découvrez comment le fouettage lent à froid préserve la richesse naturelle du karité.',
        body: `Dans notre atelier familial de Dakar, chaque fournée commence par un beurre de karité brut soigneusement sélectionné. Contrairement aux crèmes industrielles diluées à l'eau, nos chantillys sont composées à 100 % de beurres et d'huiles végétales.

Le secret de leur légèreté tient au fouettage lent, ndank ndank, à température ambiante maîtrisée. En travaillant le karité brut avec le beurre de cacao et l'huile de coco vierge pressée à froid, on obtient une mousse fondante qui pénètre rapidement sans laisser de film lourd.

Parce que nos soins ne contiennent ni conservateur ni stabilisant synthétique, la chantilly peut naturellement se ramollir lors des journées très chaudes à Dakar. Il suffit alors de placer le pot quelques minutes au frais pour retrouver toute sa tenue.

Chaque lot fabriqué porte un numéro de fabrication suivi en atelier, gage de fraîcheur et de traçabilité pour toute la famille.`,
        category: 'atelier' as const,
        reading_minutes: 3,
        seo: {
          title: "Karité fouetté artisanal à Dakar — L'atelier Namp'lee",
          description:
            "Découvrez la méthode de fouettage à froid des chantillys de karité artisanales Namp'lee préparées à Dakar.",
        },
      },
      {
        slug: 'touloucouna-et-nigelle-les-huiles-du-terroir',
        title: 'Touloucouna (carapa) et habba sawda : deux huiles précieuses pour les peaux sèches',
        excerpt:
          'Connues depuis des générations au Sénégal et au Maghreb, les huiles de carapa et de nigelle enrichissent notre chantilly aux 8 huiles végétales.',
        body: `L'huile de touloucouna, extraite des graines de Carapa procera récoltées en Casamance et en Afrique de l'Ouest, occupe une place particulière dans les rituels familiaux sénégalais. Riche et enveloppante, elle aide à assouplir et réconforter les zones très sèches ou rugueuses comme les coudes, les genoux et les talons.

Associée à l'huile de nigelle (habba sawda), à l'argan du Maroc et à l'huile de coco vierge pressée à froid, elle forme le cœur de notre chantilly aux 8 huiles végétales.

Comment l'appliquer ? Après la douche, prélevez une petite noisette et chauffez-la entre vos paumes. Massez lentement sur peau légèrement humide : quelques gestes suffisent pour nourrir la peau et les pointes sèches des cheveux.

Nos soins sont des cosmétiques du quotidien destinés au confort, à la souplesse et à l'hydratation de toute la famille.`,
        category: 'ingredients' as const,
        reading_minutes: 4,
        seo: {
          title: "Huiles de touloucouna et nigelle en cosmétique — Journal Namp'lee",
          description:
            'Tout savoir sur le carapa (touloucouna) et la nigelle (habba sawda) dans nos chantillys de karité artisanales.',
        },
      },
    ]

    for (const post of journalSeed) {
      const existing = await payload.find({
        collection: 'journal_posts',
        where: { slug: { equals: post.slug } },
        limit: 1,
        overrideAccess: true,
      })
      if (!existing.docs[0]) {
        await payload.create({
          collection: 'journal_posts',
          locale: 'fr',
          data: {
            slug: post.slug,
            title: post.title,
            excerpt: post.excerpt,
            body: post.body,
            category: post.category,
            reading_minutes: post.reading_minutes,
            status: 'published',
            published_at: '2026-12-01T09:00:00.000Z',
            seo: post.seo,
          },
          overrideAccess: true,
        })
      }
    }

    const countRes = await commerceDb.execute<{ count: string }>(
      sql`SELECT count(*)::text AS count FROM commerce.inventory_levels`,
    )
    console.log(
      `[db:seed] Terminé avec succès (inventory_levels=${countRes.rows[0]?.count ?? '0'}).`,
    )
  } finally {
    if (typeof payload.db.destroy === 'function') {
      await payload.db.destroy()
    }
    await pool.end()
  }
}

runSeed()
  .then(() => {
    process.exit(0)
  })
  .catch((error) => {
    console.error('[db:seed] Échec du seed :', error)
    process.exit(1)
  })
