import type { CollectionConfig } from 'payload'
import { containsProhibitedMedicalClaim } from '@/modules/shared'
import { isOwner, isOwnerOrManager, neverAllow } from '../access'

export const Pages: CollectionConfig = {
  slug: 'pages',
  labels: { singular: 'Page', plural: 'Pages éditoriales' },
  admin: { useAsTitle: 'title', group: 'Contenu & Légal' },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwner,
  },
  fields: [
    { name: 'slug', label: 'Slug URL', type: 'text', unique: true, required: true },
    { name: 'title', label: 'Titre', type: 'text', localized: true, required: true },
    { name: 'content', label: 'Contenu', type: 'textarea', localized: true },
    {
      name: 'seo',
      label: 'SEO',
      type: 'group',
      fields: [
        { name: 'title', label: 'Titre SEO', type: 'text', localized: true },
        { name: 'description', label: 'Description SEO', type: 'textarea', localized: true },
      ],
    },
  ],
}

export const LegalDocuments: CollectionConfig = {
  slug: 'legal_documents',
  labels: { singular: 'Document légal', plural: 'Documents légaux' },
  admin: {
    useAsTitle: 'version',
    defaultColumns: ['type', 'version', 'is_current', 'published_at'],
    group: 'Contenu & Légal',
  },
  access: {
    read: () => true,
    create: isOwner,
    update: isOwner,
    delete: neverAllow,
  },
  fields: [
    {
      name: 'type',
      label: 'Type de document',
      type: 'select',
      required: true,
      options: [
        { label: 'CGV', value: 'cgv' },
        { label: 'Politique de confidentialité', value: 'confidentialite' },
        { label: 'Mentions légales', value: 'mentions_legales' },
        { label: 'Livraison & Retours', value: 'livraison_retours' },
      ],
    },
    { name: 'version', label: 'Version (ex. 1.0.0)', type: 'text', required: true },
    { name: 'content', label: 'Contenu', type: 'textarea', localized: true, required: true },
    { name: 'published_at', label: 'Date de publication', type: 'date' },
    { name: 'is_current', label: 'Version en vigueur', type: 'checkbox', defaultValue: false },
  ],
  hooks: {
    beforeValidate: [
      ({ data, originalDoc }) => {
        if (originalDoc?.published_at && data) {
          const contentChanged =
            data.content !== undefined && data.content !== originalDoc.content
          const versionChanged =
            data.version !== undefined && data.version !== originalDoc.version
          if (contentChanged || versionChanged) {
            throw new Error(
              'Un document légal publié est immuable (§6.1) : créez une nouvelle version.',
            )
          }
        }
        return data
      },
    ],
  },
}

export const KbArticles: CollectionConfig = {
  slug: 'kb_articles',
  labels: { singular: 'Fiche connaissance', plural: 'Base de connaissances (IA / FAQ)' },
  admin: { useAsTitle: 'title', defaultColumns: ['key', 'title', 'status'], group: 'Contenu & Légal' },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwner,
  },
  fields: [
    {
      name: 'key',
      label: 'Clé thématique',
      type: 'select',
      unique: true,
      required: true,
      options: [
        { label: 'Livraison', value: 'livraison' },
        { label: 'Zones', value: 'zones' },
        { label: 'Paiement', value: 'paiement' },
        { label: 'Retours', value: 'retours' },
        { label: 'Confirmation', value: 'confirmation' },
        { label: 'Horaires', value: 'horaires' },
        { label: 'Contact', value: 'contact' },
        { label: 'Conservation', value: 'conservation' },
      ],
    },
    { name: 'title', label: 'Titre', type: 'text', localized: true, required: true },
    {
      name: 'body',
      label: 'Texte (≤ 800 car.)',
      type: 'textarea',
      localized: true,
      maxLength: 800,
      required: true,
    },
    {
      name: 'status',
      label: 'Statut',
      type: 'select',
      defaultValue: 'active',
      required: true,
      options: [
        { label: 'Brouillon', value: 'draft' },
        { label: 'Active', value: 'active' },
      ],
    },
  ],
}

export const MessageTemplates: CollectionConfig = {
  slug: 'message_templates',
  labels: { singular: 'Modèle de message', plural: 'Modèles de messages' },
  admin: {
    useAsTitle: 'key',
    defaultColumns: ['key', 'channel', 'locale', 'approval_status'],
    group: 'Contenu & Légal',
  },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwner,
  },
  fields: [
    { name: 'key', label: 'Clé (ex. order.received)', type: 'text', required: true },
    {
      name: 'channel',
      label: 'Canal',
      type: 'select',
      required: true,
      options: [
        { label: 'Email', value: 'email' },
        { label: 'WhatsApp', value: 'whatsapp' },
      ],
    },
    {
      name: 'locale',
      label: 'Langue',
      type: 'select',
      defaultValue: 'fr',
      required: true,
      options: [
        { label: 'Français', value: 'fr' },
        { label: 'Wolof', value: 'wo' },
      ],
    },
    { name: 'subject', label: 'Objet (email)', type: 'text' },
    { name: 'body', label: 'Corps du message', type: 'textarea', required: true },
    { name: 'meta_template_name', label: 'Nom template Meta (Phase 4)', type: 'text' },
    {
      name: 'approval_status',
      label: 'Approbation Meta',
      type: 'select',
      defaultValue: 'not_required',
      required: true,
      options: [
        { label: 'Non requis', value: 'not_required' },
        { label: 'En attente', value: 'pending' },
        { label: 'Approuvé', value: 'approved' },
        { label: 'Rejeté', value: 'rejected' },
      ],
    },
  ],
}

export const JournalPosts: CollectionConfig = {
  slug: 'journal_posts',
  labels: { singular: 'Article du journal', plural: 'Journal éditorial (SEO)' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'category', 'status', 'published_at'],
    group: 'Contenu & Légal',
  },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwner,
  },
  fields: [
    { name: 'slug', label: 'Slug URL', type: 'text', unique: true, required: true },
    { name: 'title', label: 'Titre', type: 'text', localized: true, required: true },
    {
      name: 'excerpt',
      label: 'Chapô (≤ 320 car.)',
      type: 'textarea',
      localized: true,
      maxLength: 320,
      required: true,
    },
    { name: 'body', label: 'Corps de l’article', type: 'textarea', localized: true, required: true },
    {
      name: 'category',
      label: 'Rubrique',
      type: 'select',
      defaultValue: 'ingredients',
      required: true,
      options: [
        { label: 'Ingrédients du terroir', value: 'ingredients' },
        { label: 'Rituels & textures', value: 'rituels' },
        { label: "Dans l'atelier", value: 'atelier' },
      ],
    },
    {
      name: 'reading_minutes',
      label: 'Temps de lecture (minutes)',
      type: 'number',
      min: 1,
      defaultValue: 3,
      required: true,
    },
    { name: 'cover_image', label: 'Image de couverture', type: 'upload', relationTo: 'media' },
    {
      name: 'related_products',
      label: 'Soins associés',
      type: 'relationship',
      relationTo: 'products',
      hasMany: true,
    },
    {
      name: 'status',
      label: 'Statut',
      type: 'select',
      defaultValue: 'draft',
      required: true,
      options: [
        { label: 'Brouillon', value: 'draft' },
        { label: 'Publié', value: 'published' },
      ],
    },
    { name: 'published_at', label: 'Date de publication', type: 'date' },
    {
      name: 'seo',
      label: 'SEO',
      type: 'group',
      fields: [
        { name: 'title', label: 'Titre SEO', type: 'text', localized: true },
        { name: 'description', label: 'Description SEO', type: 'textarea', localized: true },
      ],
    },
  ],
  hooks: {
    beforeValidate: [
      ({ data, originalDoc }) => {
        const nextStatus = data?.status ?? originalDoc?.status
        if (nextStatus === 'published') {
          const textToCheck = [
            data?.title ?? originalDoc?.title ?? '',
            data?.excerpt ?? originalDoc?.excerpt ?? '',
            data?.body ?? originalDoc?.body ?? '',
          ].join(' ')
          if (containsProhibitedMedicalClaim(textToCheck)) {
            throw new Error(
              'Publication refusée (§13.1) : cet article contient une allégation médicale interdite pour un produit cosmétique.',
            )
          }
          if (data && !data.published_at && !originalDoc?.published_at) {
            data.published_at = new Date().toISOString()
          }
        }
        return data
      },
    ],
  },
}
