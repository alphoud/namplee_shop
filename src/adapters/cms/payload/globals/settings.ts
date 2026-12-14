import type { GlobalConfig } from 'payload'
import { isOwner, isOwnerOrManager } from '../access'

export const BusinessProfile: GlobalConfig = {
  slug: 'business_profile',
  label: "Profil d'entreprise & Légal",
  admin: {
    group: 'Équipe & Réglages',
  },
  access: {
    read: () => true,
    update: isOwner,
  },
  fields: [
    {
      name: 'legal_status',
      label: 'Statut juridique',
      type: 'select',
      required: true,
      defaultValue: 'individual_unregistered',
      options: [
        { label: 'Gestion personnelle (non immatriculée)', value: 'individual_unregistered' },
        { label: 'Entreprise Individuelle', value: 'entreprise_individuelle' },
        { label: 'SUARL', value: 'suarl' },
        { label: 'SARL', value: 'sarl' },
        { label: 'SAS', value: 'sas' },
        { label: 'GIE', value: 'gie' },
      ],
    },
    { name: 'trade_name', label: 'Nom commercial', type: 'text', defaultValue: "Namp'lee", required: true },
    { name: 'legal_name', label: 'Raison sociale', type: 'text' },
    {
      name: 'responsible_person_name',
      label: 'Nom du responsable',
      type: 'text',
      defaultValue: 'À confirmer',
      required: true,
    },
    { name: 'address_line', label: 'Adresse', type: 'text' },
    { name: 'city', label: 'Ville', type: 'text', defaultValue: 'Dakar', required: true },
    { name: 'country', label: 'Pays (code ISO)', type: 'text', defaultValue: 'SN', required: true },
    {
      name: 'phones',
      label: 'Téléphones',
      type: 'array',
      fields: [{ name: 'phone_e164', label: 'Numéro E.164', type: 'text', required: true }],
    },
    { name: 'contact_email', label: 'Email de contact', type: 'email' },
    { name: 'rccm', label: 'RCCM', type: 'text' },
    { name: 'ninea', label: 'NINEA', type: 'text' },
    {
      name: 'tax_regime',
      label: 'Régime fiscal',
      type: 'select',
      defaultValue: 'none',
      required: true,
      options: [
        { label: 'Aucun (non immatriculé)', value: 'none' },
        { label: 'CGU', value: 'cgu' },
        { label: 'Réel simplifié', value: 'reel_simplifie' },
        { label: 'Réel normal', value: 'reel_normal' },
      ],
    },
    { name: 'vat_registered', label: 'Assujetti TVA', type: 'checkbox', defaultValue: false },
    { name: 'vat_rate_bps', label: 'Taux TVA (bps, 1800 = 18%)', type: 'number', defaultValue: 1800 },
    { name: 'prices_include_tax', label: 'Prix affichés TTC', type: 'checkbox', defaultValue: true },
    { name: 'cdp_declaration_ref', label: 'Référence déclaration CDP', type: 'text' },
    { name: 'arp_reference', label: 'Référence dossier ARP', type: 'text' },
    {
      name: 'hosting_mention',
      label: "Mention d'hébergement (obligatoire)",
      type: 'textarea',
      defaultValue: 'Hébergement en cours de configuration (Union européenne).',
      required: true,
    },
    { name: 'receipt_footer', label: 'Pied de page des reçus', type: 'textarea', localized: true },
    { name: 'invoice_footer', label: 'Pied de page des factures', type: 'textarea', localized: true },
    { name: 'effective_from', label: "Date d'effet du statut", type: 'date' },
  ],
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (data?.legal_status && data.legal_status !== 'individual_unregistered') {
          if (!data.rccm || !data.ninea) {
            throw new Error(
              '§6.1 : Les champs RCCM et NINEA sont obligatoires dès que legal_status est différent de individual_unregistered.',
            )
          }
        }
        return data
      },
    ],
  },
}

export const ShopSettings: GlobalConfig = {
  slug: 'shop_settings',
  label: 'Réglages boutique',
  admin: {
    group: 'Équipe & Réglages',
  },
  access: {
    read: () => true,
    update: isOwner,
  },
  fields: [
    { name: 'display_name', label: 'Nom affiché', type: 'text', defaultValue: "Namp'lee", required: true },
    {
      name: 'whatsapp_numbers',
      label: 'Numéros WhatsApp',
      type: 'array',
      fields: [
        { name: 'e164', label: 'Numéro E.164', type: 'text', required: true },
        { name: 'label', label: 'Libellé', type: 'text', required: true },
        { name: 'primary', label: 'Principal', type: 'checkbox', defaultValue: false },
      ],
    },
    { name: 'contact_email', label: 'Email boutique', type: 'email' },
    {
      name: 'opening_hours',
      label: "Horaires d'ouverture",
      type: 'text',
      localized: true,
      defaultValue: 'Lundi–samedi, 8 h–20 h',
    },
    {
      name: 'confirmation_window_hours',
      label: 'Fenêtre de confirmation (heures)',
      type: 'number',
      defaultValue: 24,
      min: 1,
      required: true,
    },
    {
      name: 'max_unconfirmed_orders_per_phone',
      label: 'Max commandes en attente par téléphone',
      type: 'number',
      defaultValue: 2,
      min: 1,
      required: true,
    },
    {
      name: 'reputation_incident_threshold',
      label: "Seuil d'incidents prépaiement obligatoire",
      type: 'number',
      defaultValue: 2,
      min: 1,
      required: true,
    },
    {
      name: 'max_qty_per_line',
      label: 'Quantité max par ligne',
      type: 'number',
      defaultValue: 10,
      min: 1,
      required: true,
    },
    {
      name: 'max_items_per_order',
      label: 'Articles max par commande',
      type: 'number',
      defaultValue: 20,
      min: 1,
      required: true,
    },
    {
      name: 'low_stock_default_threshold',
      label: 'Seuil stock bas par défaut',
      type: 'number',
      defaultValue: 5,
      min: 0,
      required: true,
    },
    {
      name: 'order_number_prefix',
      label: 'Préfixe numéro commande',
      type: 'text',
      defaultValue: 'NMP',
      required: true,
    },
    { name: 'pickup_enabled', label: 'Retrait atelier activé', type: 'checkbox', defaultValue: false },
    { name: 'announcement_bar', label: "Barre d'annonce", type: 'text', localized: true },
    { name: 'assistant_enabled', label: 'Assistant IA activé', type: 'checkbox', defaultValue: false },
    {
      name: 'assistant_persona_name',
      label: "Nom de l'assistante IA",
      type: 'text',
      defaultValue: 'Arame',
    },
    {
      name: 'ai_daily_token_budget',
      label: 'Budget quotidien jetons IA',
      type: 'number',
      defaultValue: 500000,
      min: 0,
    },
    {
      name: 'back_in_stock_enabled',
      label: 'Alertes retour en stock activées',
      type: 'checkbox',
      defaultValue: true,
    },
    { name: 'maintenance_mode', label: 'Mode maintenance', type: 'checkbox', defaultValue: false },
  ],
}

export { isOwnerOrManager }
