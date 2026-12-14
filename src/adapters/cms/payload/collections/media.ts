import type { CollectionConfig } from 'payload'
import { isActiveAdmin, isOwnerOrManager } from '../access'

export const Media: CollectionConfig = {
  slug: 'media',
  labels: {
    singular: 'Média',
    plural: 'Médias',
  },
  admin: {
    group: 'Catalogue',
  },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwnerOrManager,
  },
  upload: {
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
    focalPoint: true,
    formatOptions: {
      format: 'webp',
      options: { quality: 82 },
    },
    imageSizes: [
      { name: 'card_sm', width: 480, height: 600, position: 'centre' },
      { name: 'card_md', width: 768, height: 960, position: 'centre' },
      { name: 'card_lg', width: 1080, height: 1350, position: 'centre' },
      { name: 'thumb_sm', width: 160, height: 160, position: 'centre' },
      { name: 'thumb_md', width: 320, height: 320, position: 'centre' },
      { name: 'og', width: 1200, height: 630, position: 'centre' },
    ],
  },
  fields: [
    {
      name: 'alt',
      label: 'Texte alternatif (accessibilité)',
      type: 'text',
      localized: true,
      required: true,
    },
  ],
  hooks: {
    beforeValidate: [
      ({ req }) => {
        if (!req.file) return
        if (req.file.size > 10 * 1024 * 1024) {
          throw new Error('Fichier trop volumineux (maximum 10 Mo).')
        }
        const buf = req.file.data
        if (!Buffer.isBuffer(buf) || buf.length < 12) {
          throw new Error('Fichier image invalide ou vide.')
        }
        const headAscii = buf.subarray(0, 64).toString('utf8').trimStart().toLowerCase()
        if (headAscii.startsWith('<svg') || headAscii.startsWith('<?xml')) {
          throw new Error('Sécurité (§6.1 / §12.3) : Les fichiers SVG sont strictement interdits.')
        }
        const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
        const isPng =
          buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
        const isWebp =
          buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
          buf.subarray(8, 12).toString('ascii') === 'WEBP'
        const ftyp = buf.subarray(4, 12).toString('ascii')
        const isAvif = ftyp === 'ftypavif' || ftyp === 'ftypavis' || ftyp === 'ftypmif1'

        if (!isJpeg && !isPng && !isWebp && !isAvif) {
          throw new Error(
            'Format binaire non autorisé : seuls JPEG, PNG, WebP et AVIF réels sont acceptés.',
          )
        }
      },
    ],
  },
}

export const Categories: CollectionConfig = {
  slug: 'categories',
  labels: {
    singular: 'Catégorie',
    plural: 'Catégories',
  },
  admin: {
    useAsTitle: 'name',
    group: 'Catalogue',
  },
  access: {
    read: () => true,
    create: isOwnerOrManager,
    update: isOwnerOrManager,
    delete: isOwnerOrManager,
  },
  fields: [
    { name: 'name', label: 'Nom', type: 'text', localized: true, required: true },
    { name: 'slug', label: 'Slug', type: 'text', unique: true, required: true },
    { name: 'position', label: 'Ordre', type: 'number', defaultValue: 0, required: true },
  ],
}

export { isActiveAdmin }
