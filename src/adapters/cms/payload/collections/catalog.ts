import type { CollectionConfig } from 'payload'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import { evaluatePublicationChecklist } from '@/modules/catalog'
import { isOwnerOrManager, neverAllow } from '../access'

export const Ingredients: CollectionConfig = {
  slug: 'ingredients',
  labels: {
    singular: 'Ingrédient',
    plural: 'Ingrédients',
  },
  admin: {
    useAsTitle: 'common_name',
    defaultColumns: ['common_name', 'inci_name', 'local_names', 'organic_certified'],
    group: 'Catalogue',
  },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwnerOrManager,
  },
  fields: [
    { name: 'inci_name', label: 'Nom INCI', type: 'text', unique: true, required: true },
    { name: 'common_name', label: 'Nom courant', type: 'text', localized: true, required: true },
    { name: 'local_names', label: 'Noms locaux (ex. touloucouna)', type: 'text' },
    { name: 'role', label: 'Rôle expliqué simplement', type: 'textarea', localized: true },
    { name: 'origin', label: 'Origine', type: 'text' },
    {
      name: 'organic_certified',
      label: 'Certifié bio (certificat requis)',
      type: 'checkbox',
      defaultValue: false,
      required: true,
    },
    {
      name: 'certificate',
      label: 'Certificat fournisseur',
      type: 'upload',
      relationTo: 'media',
    },
    { name: 'allergen_note', label: 'Note allergène', type: 'text', localized: true },
  ],
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (data?.organic_certified === true && !data.certificate) {
          throw new Error(
            'BR-CAT-04 : Un certificat fournisseur est obligatoire pour activer la mention bio sur un ingrédient.',
          )
        }
        return data
      },
    ],
  },
}

export const Products: CollectionConfig = {
  slug: 'products',
  labels: {
    singular: 'Produit',
    plural: 'Produits',
  },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'code', 'status', 'merch_position'],
    group: 'Catalogue',
  },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: neverAllow,
  },
  fields: [
    { name: 'code', label: 'Code interne (ex. CKC, K8H)', type: 'text', unique: true },
    { name: 'slug', label: 'Slug URL', type: 'text', unique: true, required: true },
    {
      name: 'status',
      label: 'Statut',
      type: 'select',
      required: true,
      defaultValue: 'draft',
      options: [
        { label: 'Brouillon (draft)', value: 'draft' },
        { label: 'Publié (active)', value: 'active' },
        { label: 'Archivé (archived)', value: 'archived' },
      ],
    },
    { name: 'name', label: 'Nom du produit', type: 'text', localized: true, required: true },
    { name: 'tagline', label: 'Accroche (≤ 90 car.)', type: 'text', localized: true, maxLength: 90 },
    {
      name: 'short_description',
      label: 'Description courte (≤ 200 car.)',
      type: 'textarea',
      localized: true,
      maxLength: 200,
    },
    { name: 'description', label: 'Description complète', type: 'textarea', localized: true },
    {
      name: 'for_whom',
      label: 'Pour qui',
      type: 'select',
      hasMany: true,
      options: [
        { label: 'Corps', value: 'corps' },
        { label: 'Cheveux', value: 'cheveux' },
        { label: 'Mains & pieds', value: 'mains_pieds' },
        { label: 'Toute la famille', value: 'toute_la_famille' },
      ],
    },
    {
      name: 'needs',
      label: 'Besoins',
      type: 'select',
      hasMany: true,
      options: [
        { label: 'Hydratation', value: 'hydratation' },
        { label: 'Nutrition', value: 'nutrition' },
        { label: 'Peaux rugueuses', value: 'peaux_rugueuses' },
        { label: 'Imperfections', value: 'imperfections' },
        { label: 'Parfum', value: 'parfum' },
        { label: 'Cheveux secs', value: 'cheveux_secs' },
      ],
    },
    {
      name: 'benefits',
      label: 'Bienfaits (allégations approuvées)',
      type: 'array',
      localized: true,
      maxRows: 6,
      fields: [{ name: 'text', label: 'Bienfait', type: 'text', maxLength: 120, required: true }],
    },
    { name: 'usage', label: "Conseils d'utilisation", type: 'textarea', localized: true },
    { name: 'precautions', label: 'Précautions', type: 'textarea', localized: true },
    { name: 'storage_advice', label: 'Conservation', type: 'textarea', localized: true },
    { name: 'scent', label: 'Parfum', type: 'text', localized: true },
    { name: 'texture', label: 'Texture', type: 'text', localized: true },
    {
      name: 'key_ingredients',
      label: 'Ingrédients clés (max 6)',
      type: 'relationship',
      relationTo: 'ingredients',
      hasMany: true,
      maxRows: 6,
    },
    {
      name: 'composition',
      label: 'Composition complète (ordre INCI)',
      type: 'relationship',
      relationTo: 'ingredients',
      hasMany: true,
    },
    {
      name: 'composition_complete',
      label: 'Composition INCI complète vérifiée',
      type: 'checkbox',
      defaultValue: false,
      required: true,
    },
    {
      name: 'gallery',
      label: 'Galerie photos',
      type: 'relationship',
      relationTo: 'media',
      hasMany: true,
    },
    { name: 'is_new', label: 'Badge Nouveauté', type: 'checkbox', defaultValue: false },
    { name: 'merch_position', label: 'Position merchandising', type: 'number', defaultValue: 100 },
    {
      name: 'categories',
      label: 'Catégories',
      type: 'relationship',
      relationTo: 'categories',
      hasMany: true,
    },
    {
      name: 'related_products',
      label: 'Produits associés',
      type: 'relationship',
      relationTo: 'products',
      hasMany: true,
    },
    {
      name: 'faq',
      label: 'FAQ produit',
      type: 'array',
      localized: true,
      fields: [
        { name: 'question', label: 'Question', type: 'text', required: true },
        { name: 'answer', label: 'Réponse', type: 'textarea', required: true },
      ],
    },
    {
      name: 'seo',
      label: 'SEO',
      type: 'group',
      fields: [
        { name: 'title', label: 'Titre SEO (≤ 60 car.)', type: 'text', localized: true },
        {
          name: 'description',
          label: 'Meta description (≤ 155 car.)',
          type: 'textarea',
          localized: true,
        },
        { name: 'og_image', label: 'Image Open Graph', type: 'upload', relationTo: 'media' },
      ],
    },
    {
      name: 'made_in',
      label: 'Origine fabrication',
      type: 'text',
      defaultValue: 'Fait à la main à Dakar',
    },
  ],
  hooks: {
    beforeChange: [
      async ({ data, originalDoc, req }) => {
        const nextStatus = data?.status ?? originalDoc?.status
        if (nextStatus !== 'active') {
          return data
        }

        const productId = originalDoc?.id ? String(originalDoc.id) : null
        const merged = { ...originalDoc, ...data }

        const variantsRes = productId
          ? await req.payload.find({
              collection: 'product_variants',
              where: { product: { equals: productId } },
              limit: 100,
              overrideAccess: true,
            })
          : { docs: [] }

        const galleryIds: string[] = Array.isArray(merged.gallery)
          ? merged.gallery
              .map((g: unknown) =>
                typeof g === 'string'
                  ? g
                  : g && typeof g === 'object' && 'id' in g
                    ? String((g as { id: unknown }).id)
                    : '',
              )
              .filter(Boolean)
          : []

        const mediaDocs =
          galleryIds.length > 0
            ? (
                await req.payload.find({
                  collection: 'media',
                  locale: 'fr',
                  where: { id: { in: galleryIds } },
                  limit: galleryIds.length,
                  overrideAccess: true,
                })
              ).docs
            : []

        const compositionIds: string[] = Array.isArray(merged.composition)
          ? merged.composition
              .map((c: unknown) =>
                typeof c === 'string'
                  ? c
                  : c && typeof c === 'object' && 'id' in c
                    ? String((c as { id: unknown }).id)
                    : '',
              )
              .filter(Boolean)
          : []

        const ingredientDocs =
          compositionIds.length > 0
            ? (
                await req.payload.find({
                  collection: 'ingredients',
                  locale: 'fr',
                  where: { id: { in: compositionIds } },
                  limit: compositionIds.length,
                  overrideAccess: true,
                })
              ).docs
            : []

        const benefitsFr = Array.isArray(merged.benefits)
          ? merged.benefits
              .map((b: unknown) =>
                b && typeof b === 'object' && 'text' in b
                  ? String((b as { text?: unknown }).text ?? '')
                  : '',
              )
              .filter(Boolean)
          : []

        const checklist = evaluatePublicationChecklist({
          nameFr: merged.name,
          taglineFr: merged.tagline,
          shortDescriptionFr: merged.short_description,
          descriptionFr: merged.description,
          usageFr: merged.usage,
          precautionsFr: merged.precautions,
          benefitsFr,
          compositionComplete: Boolean(merged.composition_complete),
          composition: ingredientDocs.map((ing) => {
            const raw = ing as unknown as {
              inci_name?: string
              organic_certified?: boolean
              certificate?: unknown
            }
            return {
              inciName: raw.inci_name ?? '',
              organicCertified: Boolean(raw.organic_certified),
              hasCertificate: Boolean(raw.certificate),
            }
          }),
          gallery: mediaDocs.map((m) => ({
            altFr: (m as unknown as { alt?: string | null }).alt ?? null,
          })),
          variants: variantsRes.docs.map((v) => {
            const raw = v as unknown as {
              status?: 'active' | 'archived'
              price_xof?: number | null
              net_quantity?: number | null
            }
            return {
              status: raw.status ?? 'archived',
              priceXof: raw.price_xof ?? null,
              netQuantity: raw.net_quantity ?? null,
            }
          }),
        })

        if (!checklist.canPublish) {
          throw new Error(
            `BR-CAT-02 : Publication impossible tant que la checklist (§9.6) n'est pas complète :\n- ${checklist.missingItems.join('\n- ')}`,
          )
        }

        return data
      },
    ],
  },
}

export const ProductVariants: CollectionConfig = {
  slug: 'product_variants',
  labels: {
    singular: 'Variante produit',
    plural: 'Variantes produits',
  },
  admin: {
    useAsTitle: 'sku',
    defaultColumns: ['sku', 'product', 'format_label', 'price_xof', 'status'],
    group: 'Catalogue',
  },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: neverAllow,
  },
  fields: [
    {
      name: 'product',
      label: 'Produit',
      type: 'relationship',
      relationTo: 'products',
      required: true,
    },
    { name: 'sku', label: 'SKU (ex. NMP-CKC-001)', type: 'text', unique: true, required: true },
    { name: 'format_label', label: 'Libellé format', type: 'text', localized: true, required: true },
    {
      name: 'packaging',
      label: 'Packaging',
      type: 'select',
      required: true,
      defaultValue: 'pot_plastique',
      options: [
        { label: 'Pot plastique', value: 'pot_plastique' },
        { label: 'Bocal verre', value: 'bocal_verre' },
        { label: 'Autre', value: 'autre' },
      ],
    },
    { name: 'net_quantity', label: 'Quantité nette', type: 'number', min: 1 },
    {
      name: 'unit',
      label: 'Unité',
      type: 'select',
      defaultValue: 'g',
      options: [
        { label: 'g', value: 'g' },
        { label: 'ml', value: 'ml' },
      ],
    },
    { name: 'price_xof', label: 'Prix (F CFA)', type: 'number', min: 1, required: true },
    { name: 'compare_at_price_xof', label: 'Prix barré (F CFA)', type: 'number', min: 1 },
    { name: 'weight_g', label: 'Poids colis (g)', type: 'number', min: 1 },
    { name: 'is_default', label: 'Variante par défaut', type: 'checkbox', defaultValue: false },
    { name: 'position', label: 'Ordre', type: 'number', defaultValue: 0 },
    {
      name: 'status',
      label: 'Statut',
      type: 'select',
      required: true,
      defaultValue: 'active',
      options: [
        { label: 'Active', value: 'active' },
        { label: 'Archivée', value: 'archived' },
      ],
    },
  ],
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (
          data?.price_xof !== undefined &&
          (!Number.isInteger(data.price_xof) || data.price_xof <= 0)
        ) {
          throw new Error('R4 : Le prix doit être un entier XOF strictement positif.')
        }
        if (
          data?.compare_at_price_xof !== undefined &&
          data.compare_at_price_xof !== null &&
          data.price_xof !== undefined &&
          data.compare_at_price_xof <= data.price_xof
        ) {
          throw new Error('Le prix barré doit être strictement supérieur au prix de vente.')
        }
        return data
      },
    ],
    afterChange: [
      async ({ doc }) => {
        if (doc?.id && doc?.sku) {
          const repo = new DrizzleInventoryRepository(getCommerceDb())
          await repo.ensureLevel(String(doc.id), String(doc.sku))
        }
      },
    ],
  },
}
