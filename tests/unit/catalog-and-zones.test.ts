import { describe, expect, it } from 'vitest'
import {
  evaluatePublicationChecklist,
  sortProductsByAvailability,
  type ProductPublicationCandidate,
} from '@/modules/catalog'
import { validateZoneSelection, type DeliveryZone } from '@/modules/fulfillment'
import { Money } from '@/modules/shared'

function validCandidate(): ProductPublicationCandidate {
  return {
    nameFr: 'Chantilly de karité, cacao & coco',
    taglineFr: 'Karité fouetté, beurre de cacao brut et coco vierge.',
    shortDescriptionFr: 'Une chantilly fondante pour hydrater la peau.',
    descriptionFr: 'Pur karité fouetté et allégé avec beurre de cacao brut et huile de coco.',
    usageFr: 'Appliquer une noisette sur peau propre.',
    precautionsFr: 'Usage externe uniquement. Test au pli du coude recommandé.',
    benefitsFr: ['Hydrate intensément la peau', 'Texture fouettée légère'],
    compositionComplete: true,
    composition: [
      { inciName: 'Butyrospermum Parkii Butter', organicCertified: false, hasCertificate: false },
    ],
    gallery: [{ altFr: 'Pot de chantilly de karité cacao coco sur lin naturel' }],
    variants: [{ status: 'active', priceXof: 6000, netQuantity: 250 }],
  }
}

describe('Catalogue : checklist de publication (§9.6) et tri BR-STK-02', () => {
  it('autorise la publication quand tous les critères sont satisfaits', () => {
    const res = evaluatePublicationChecklist(validCandidate())
    expect(res.canPublish).toBe(true)
    expect(res.missingItems).toEqual([])
  })

  it('bloque la publication si la quantité nette, la photo ou la composition INCI manque', () => {
    const res = evaluatePublicationChecklist({
      ...validCandidate(),
      compositionComplete: false,
      gallery: [],
      variants: [{ status: 'active', priceXof: 6000, netQuantity: null }],
    })
    expect(res.canPublish).toBe(false)
    expect(res.missingItems.length).toBeGreaterThanOrEqual(3)
  })

  it('bloque les allégations médicales interdites (§11.6) et la mention bio sans certificat (BR-CAT-04)', () => {
    const medical = evaluatePublicationChecklist({
      ...validCandidate(),
      benefitsFr: ["Guérit l'eczéma et soulage la fatigue"],
    })
    expect(medical.canPublish).toBe(false)
    expect(medical.missingItems.some((m) => m.includes('Allégation'))).toBe(true)

    const bioWithoutCert = evaluatePublicationChecklist({
      ...validCandidate(),
      nameFr: 'Chantilly karité bio',
    })
    expect(bioWithoutCert.canPublish).toBe(false)
    expect(bioWithoutCert.missingItems.some((m) => m.includes('BR-CAT-04'))).toBe(true)

    const bioWithCert = evaluatePublicationChecklist({
      ...validCandidate(),
      nameFr: 'Chantilly karité bio',
      composition: [
        { inciName: 'Butyrospermum Parkii Butter', organicCertified: true, hasCertificate: true },
      ],
    })
    expect(bioWithCert.canPublish).toBe(true)
  })

  it('trie strictement in_stock > low_stock > out_of_stock puis merchPosition croissant (BR-STK-02)', () => {
    const sorted = sortProductsByAvailability([
      { id: 'epuise-top', availabilityStatus: 'out_of_stock', merchPosition: 1, createdAt: '2026-12-08T10:00:00Z' },
      { id: 'bas', availabilityStatus: 'low_stock', merchPosition: 2, createdAt: '2026-12-08T10:00:00Z' },
      { id: 'dispo-2', availabilityStatus: 'in_stock', merchPosition: 20, createdAt: '2026-12-08T10:00:00Z' },
      { id: 'dispo-1', availabilityStatus: 'in_stock', merchPosition: 10, createdAt: '2026-12-07T10:00:00Z' },
    ])

    expect(sorted.map((x) => x.id)).toEqual(['dispo-1', 'dispo-2', 'bas', 'epuise-top'])
  })
})

describe('Zones de livraison : BR-LIV-01 & BR-LIV-02', () => {
  const activeDakar: DeliveryZone = {
    id: 'dkr',
    code: 'DKR',
    name: 'Dakar ville',
    communes: ['Plateau', 'Ouakam', 'Mermoz–Sacré-Cœur'],
    fee: Money.of(1000),
    freeShippingThreshold: Money.of(10000),
    etaMinHours: 24,
    etaMaxHours: 48,
    active: true,
    position: 1,
  }

  it('valide une commune appartenant à une zone active (insensible à la casse/accents)', () => {
    const res = validateZoneSelection(activeDakar, '  plateau ')
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.value.normalizedCommune).toBe('Plateau')
  })

  it('rejette une commune hors liste fermée ou une zone inactive', () => {
    const outside = validateZoneSelection(activeDakar, 'Paris')
    expect(outside.ok).toBe(false)
    if (!outside.ok) expect(outside.error.code).toBe('ZONE_NOT_SERVED')

    const inactive = validateZoneSelection({ ...activeDakar, active: false }, 'Plateau')
    expect(inactive.ok).toBe(false)
    if (!inactive.ok) expect(inactive.error.code).toBe('ZONE_NOT_SERVED')
  })
})
