import type { CollectionConfig } from 'payload'
import { isActiveAdmin, isOwner, isOwnerOrManager } from '../access'

export const DeliveryZones: CollectionConfig = {
  slug: 'delivery_zones',
  labels: { singular: 'Zone de livraison', plural: 'Zones de livraison' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['code', 'name', 'fee_xof', 'free_shipping_threshold_xof', 'active'],
    group: 'Livraison',
  },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwner,
  },
  fields: [
    { name: 'code', label: 'Code zone (ex. DKR)', type: 'text', unique: true, required: true },
    { name: 'name', label: 'Nom de la zone', type: 'text', localized: true, required: true },
    {
      name: 'communes',
      label: 'Communes desservies',
      type: 'array',
      fields: [{ name: 'name', label: 'Commune', type: 'text', required: true }],
    },
    { name: 'fee_xof', label: 'Frais de livraison (F CFA)', type: 'number', min: 0 },
    {
      name: 'free_shipping_threshold_xof',
      label: 'Seuil livraison offerte (F CFA)',
      type: 'number',
      min: 0,
    },
    { name: 'eta_min_hours', label: 'Délai minimum (heures)', type: 'number', min: 1 },
    { name: 'eta_max_hours', label: 'Délai maximum (heures)', type: 'number', min: 1 },
    { name: 'active', label: 'Zone active', type: 'checkbox', defaultValue: false, required: true },
    { name: 'position', label: 'Ordre', type: 'number', defaultValue: 0 },
  ],
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (data?.active === true) {
          if (
            data.fee_xof === null ||
            data.fee_xof === undefined ||
            data.eta_min_hours === null ||
            data.eta_min_hours === undefined ||
            data.eta_max_hours === null ||
            data.eta_max_hours === undefined
          ) {
            throw new Error(
              'BR-LIV-02 : Une zone ne peut être activée sans frais de livraison et délais (min/max) renseignés.',
            )
          }
        }
        return data
      },
    ],
  },
}

export const Couriers: CollectionConfig = {
  slug: 'couriers',
  labels: { singular: 'Livreur', plural: 'Livreurs' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'phone_e164', 'type', 'active'],
    group: 'Livraison',
  },
  access: {
    read: isActiveAdmin,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwner,
  },
  fields: [
    { name: 'name', label: 'Nom complet', type: 'text', required: true },
    { name: 'phone_e164', label: 'Téléphone (+221...)', type: 'text', required: true },
    {
      name: 'type',
      label: 'Type',
      type: 'select',
      required: true,
      defaultValue: 'internal',
      options: [
        { label: 'Livreur interne', value: 'internal' },
        { label: 'Indépendant', value: 'freelance' },
      ],
    },
    { name: 'active', label: 'Actif', type: 'checkbox', defaultValue: true, required: true },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ],
}

export const DeliveryProviders: CollectionConfig = {
  slug: 'delivery_providers',
  labels: { singular: 'Prestataire de livraison', plural: 'Prestataires de livraison' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['code', 'name', 'mode', 'active'],
    group: 'Livraison',
  },
  access: {
    read: isActiveAdmin,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwner,
  },
  fields: [
    {
      name: 'code',
      label: 'Code',
      type: 'select',
      unique: true,
      required: true,
      options: [
        { label: 'Yango', value: 'yango' },
        { label: 'Autre prestataire', value: 'other' },
      ],
    },
    { name: 'name', label: 'Nom affiché', type: 'text', required: true },
    {
      name: 'mode',
      label: 'Mode',
      type: 'select',
      defaultValue: 'manual',
      required: true,
      options: [
        { label: 'Manuel', value: 'manual' },
        { label: 'API (Phase 4)', value: 'api' },
      ],
    },
    { name: 'tracking_url_template', label: 'Modèle URL de suivi', type: 'text' },
    { name: 'active', label: 'Actif', type: 'checkbox', defaultValue: true, required: true },
  ],
}
