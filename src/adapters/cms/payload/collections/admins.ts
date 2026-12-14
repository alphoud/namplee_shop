import type { CollectionConfig } from 'payload'
import { isOwner, isOwnerField } from '../access'

export const Admins: CollectionConfig = {
  slug: 'admins',
  labels: {
    singular: 'Administrateur',
    plural: 'Équipe admin',
  },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'email', 'role', 'active'],
    group: 'Équipe & Réglages',
  },
  auth: {
    maxLoginAttempts: 5,
    lockTime: 15 * 60 * 1000,
    tokenExpiration: 8 * 60 * 60,
    useAPIKey: false,
    cookies: {
      secure: process.env.APP_ENV !== 'local',
      sameSite: 'Lax',
    },
  },
  access: {
    read: ({ req }) => {
      if (!req.user) return false
      const role = (req.user as { role?: string }).role
      if (role === 'owner') return true
      return { id: { equals: req.user.id } }
    },
    create: isOwner,
    update: isOwner,
    delete: isOwner,
  },
  fields: [
    {
      name: 'name',
      label: 'Nom complet',
      type: 'text',
      required: true,
    },
    {
      name: 'phone_e164',
      label: 'Téléphone (+221...)',
      type: 'text',
    },
    {
      name: 'role',
      label: 'Rôle',
      type: 'select',
      required: true,
      defaultValue: 'atelier',
      options: [
        { label: 'Propriétaire (owner)', value: 'owner' },
        { label: 'Gestionnaire (manager)', value: 'manager' },
        { label: 'Atelier (atelier)', value: 'atelier' },
      ],
      access: {
        update: isOwnerField,
      },
    },
    {
      name: 'active',
      label: 'Compte actif',
      type: 'checkbox',
      required: true,
      defaultValue: true,
      access: {
        update: isOwnerField,
      },
    },
  ],
}
