import { notFound } from 'next/navigation'
import React from 'react'
import { getContainer } from '@/config/container'
import { CommercialDocumentService } from '@/modules/legal'
import { isUuid, Money } from '@/modules/shared'

export const dynamic = 'force-dynamic'

/**
 * Bon de livraison imprimable / partageable (§9.3 & BR-CMD-03).
 * Si hidePricesOnSlip est activé, AUCUN prix ni total n'apparaît dans le DOM.
 */
export default async function DeliverySlipPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  if (!isUuid(id)) notFound()

  const order = await getContainer().orderRepository.findById(id)
  if (!order) notFound()

  const slip = CommercialDocumentService.buildDeliverySlip(order)

  return (
    <article
      data-testid="delivery-slip"
      data-hide-prices={String(slip.hidePrices)}
      className="mx-auto max-w-xl rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-karite)] p-6 space-y-5"
    >
      <div className="flex items-baseline justify-between border-b border-[var(--color-fil-or)] pb-4">
        <div>
          <p className="font-display text-2xl text-[var(--color-aubergine)]">Namp&apos;lee</p>
          <p className="text-xs text-[var(--color-encre-douce)]">Bon de livraison · Dakar</p>
        </div>
        <p className="font-display text-lg text-[var(--color-encre)]">{slip.orderNumber}</p>
      </div>

      <div className="space-y-1 text-sm">
        <p>
          <strong>Destinataire :</strong> {slip.recipientName} ({slip.recipientPhoneE164})
        </p>
        <p>
          <strong>Lieu :</strong> {slip.deliveryLocation}
        </p>
        <p>
          <strong>Point de repère :</strong> {slip.landmark}
        </p>
        {slip.isSurprise && (
          <p className="mt-2 rounded-[4px] border border-[var(--color-alerte)] bg-[var(--color-lin)] px-3 py-2 text-xs font-medium text-[var(--color-alerte)]">
            Cadeau surprise : ne pas dévoiler le contenu par téléphone avant la remise.
          </p>
        )}
      </div>

      {slip.giftMessage && (
        <blockquote className="rounded-[4px] border-l-2 border-[var(--color-fil-or)] bg-[var(--color-lin)] p-4 italic text-sm">
          « {slip.giftMessage} »
        </blockquote>
      )}

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-[var(--color-pierre)] text-left text-xs uppercase text-[var(--color-encre-douce)]">
            <th className="py-2">Article</th>
            <th className="py-2 text-right">Qté</th>
            {!slip.hidePrices && <th className="py-2 text-right">Montant</th>}
          </tr>
        </thead>
        <tbody>
          {slip.items.map((item, idx) => (
            <tr key={`${item.productName}-${idx}`} className="border-b border-[var(--color-pierre)]/60">
              <td className="py-2">
                {item.productName} ({item.formatLabel})
              </td>
              <td className="py-2 text-right">{item.quantity}</td>
              {!slip.hidePrices && item.lineTotalXof !== undefined && (
                <td className="py-2 text-right">{Money.of(item.lineTotalXof).format()}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {!slip.hidePrices && slip.totalXof !== undefined && (
        <div className="flex justify-between border-t border-[var(--color-fil-or)] pt-3 font-medium">
          <span>Total</span>
          <span className="font-display text-xl text-[var(--color-aubergine)]">
            {Money.of(slip.totalXof).format()}
          </span>
        </div>
      )}
    </article>
  )
}
