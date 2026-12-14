import Link from 'next/link'
import { notFound } from 'next/navigation'
import React from 'react'
import { getContainer } from '@/config/container'
import { isUuid, Money } from '@/modules/shared'

export const dynamic = 'force-dynamic'

const DOC_TYPE_TITLES: Record<string, string> = {
  order_receipt: 'Reçu de commande',
  invoice: 'Facture fiscale',
  credit_note: 'Avoir fiscal',
  delivery_slip: 'Bon de livraison',
}

export default async function CommercialDocumentPrintPage({
  params,
}: {
  params: Promise<{ id: string; docId: string }>
}) {
  const { id, docId } = await params
  if (!isUuid(id) || !isUuid(docId)) {
    notFound()
  }

  const container = getContainer()
  const [order, doc] = await Promise.all([
    container.orderRepository.findById(id),
    container.orderRepository.findCommercialDocumentById(docId),
  ])

  if (!order || !doc || doc.orderId !== order.id) {
    notFound()
  }

  const seller = doc.sellerSnapshot
  const buyer = doc.buyerSnapshot
  const totals = doc.totalsSnapshot
  const lines = doc.linesSnapshot
  const title = DOC_TYPE_TITLES[doc.type] ?? 'Document commercial'

  const asNum = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const asStr = (v: unknown): string => (typeof v === 'string' ? v : '')

  return (
    <div className="mx-auto max-w-3xl space-y-6 rounded-[6px] border border-[var(--color-pierre)] bg-white p-6 text-[var(--color-encre)] md:p-10 print:border-0 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-fil-or)] pb-4 print:hidden">
        <Link
          href={`/admin/atelier/commandes/${order.id}`}
          className="text-sm font-medium text-[var(--color-aubergine)] underline"
        >
          ← Retour à la commande {order.orderNumber}
        </Link>
        <span className="text-xs text-[var(--color-encre-douce)]">
          Instantané immuable (OHADA — conservation 10 ans)
        </span>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-pierre)] pb-5">
        <div>
          <p className="text-xs uppercase tracking-widest text-[var(--color-encre-douce)]">
            {asStr(seller.legal_name) || asStr(seller.trade_name) || "Namp'lee"}
          </p>
          <h1 className="font-display mt-1 text-3xl text-[var(--color-aubergine)]">
            {title} {doc.number ? `n° ${doc.number}` : ''}
          </h1>
          <p className="mt-1 text-xs text-[var(--color-encre-douce)]">
            Émis le{' '}
            {new Intl.DateTimeFormat('fr-SN', { dateStyle: 'long', timeStyle: 'short' }).format(
              doc.issuedAt,
            )}{' '}
            · Commande {order.orderNumber}
          </p>
        </div>

        <div className="text-right text-xs text-[var(--color-encre-douce)] space-y-0.5">
          <p className="font-semibold text-[var(--color-encre)]">
            {asStr(seller.legal_name) || asStr(seller.trade_name)}
          </p>
          {asStr(seller.address_line) && <p>{asStr(seller.address_line)}</p>}
          <p>
            {asStr(seller.city)}
            {asStr(seller.country) ? `, ${asStr(seller.country)}` : ''}
          </p>
          {asStr(seller.ninea) && <p>NINEA : {asStr(seller.ninea)}</p>}
          {asStr(seller.rccm) && <p>RCCM : {asStr(seller.rccm)}</p>}
        </div>
      </header>

      <section className="rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)]/60 p-4 text-sm">
        <p className="text-xs uppercase tracking-wider text-[var(--color-encre-douce)]">Client</p>
        <p className="mt-1 font-medium text-[var(--color-encre)]">{asStr(buyer.name)}</p>
        <p className="text-xs text-[var(--color-encre-douce)]">
          {asStr(buyer.phone_e164)}
          {asStr(buyer.email) ? ` · ${asStr(buyer.email)}` : ''}
        </p>
      </section>

      {doc.type === 'credit_note' ? (
        <section className="rounded-[4px] border border-[var(--color-fil-or)] bg-[var(--color-lin)]/40 p-4 text-sm space-y-2">
          <p className="font-medium text-[var(--color-aubergine)]">
            Avoir sur commande {order.orderNumber}
            {asStr(totals.original_invoice_number)
              ? ` (Facture d'origine : ${asStr(totals.original_invoice_number)})`
              : ''}
          </p>
          <p className="text-[var(--color-encre-douce)]">Motif : {asStr(totals.reason)}</p>
          <div className="border-t border-[var(--color-pierre)] pt-3 space-y-1">
            <div className="flex justify-between text-base font-semibold text-[var(--color-aubergine)]">
              <span>Montant remboursé (TTC)</span>
              <span>- {Money.of(asNum(totals.refund_amount_xof)).format()}</span>
            </div>
            {asNum(totals.tax_refunded_xof) > 0 && (
              <div className="flex justify-between text-xs text-[var(--color-encre-douce)]">
                <span>Dont TVA régularisée</span>
                <span>- {Money.of(asNum(totals.tax_refunded_xof)).format()}</span>
              </div>
            )}
          </div>
        </section>
      ) : (
        <>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--color-pierre)] text-left text-xs uppercase text-[var(--color-encre-douce)]">
                <th className="py-2">Article</th>
                <th className="py-2 text-right">PU</th>
                <th className="py-2 text-right">Qté</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-pierre)]">
              {lines.map((line, idx) => (
                <tr key={idx}>
                  <td className="py-2.5">
                    <p className="font-medium">{asStr(line.product_name)}</p>
                    <p className="text-xs text-[var(--color-encre-douce)]">
                      {asStr(line.format_label)} · {asStr(line.sku)}
                    </p>
                  </td>
                  <td className="py-2.5 text-right">{Money.of(asNum(line.unit_price_xof)).format()}</td>
                  <td className="py-2.5 text-right">{asNum(line.quantity)}</td>
                  <td className="py-2.5 text-right font-medium">
                    {Money.of(asNum(line.line_total_xof)).format()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="ml-auto max-w-xs space-y-1.5 border-t border-[var(--color-fil-or)] pt-3 text-sm">
            <div className="flex justify-between text-[var(--color-encre-douce)]">
              <span>Sous-total</span>
              <span>{Money.of(asNum(totals.subtotal_xof)).format()}</span>
            </div>
            {asNum(totals.discount_xof) > 0 && (
              <div className="flex justify-between text-[var(--color-succes)]">
                <span>Remise</span>
                <span>- {Money.of(asNum(totals.discount_xof)).format()}</span>
              </div>
            )}
            <div className="flex justify-between text-[var(--color-encre-douce)]">
              <span>Livraison</span>
              <span>
                {asNum(totals.shipping_fee_xof) === 0
                  ? 'Offerte'
                  : Money.of(asNum(totals.shipping_fee_xof)).format()}
              </span>
            </div>
            {asNum(totals.tax_included_xof) > 0 && (
              <div className="flex justify-between text-xs text-[var(--color-encre-douce)]">
                <span>Dont TVA incluse</span>
                <span>{Money.of(asNum(totals.tax_included_xof)).format()}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-[var(--color-pierre)] pt-2 text-base font-semibold text-[var(--color-aubergine)]">
              <span>Total TTC</span>
              <span>{Money.of(asNum(totals.total_xof)).format()}</span>
            </div>
          </div>
        </>
      )}

      <footer className="border-t border-[var(--color-pierre)] pt-4 text-xs text-[var(--color-encre-douce)]">
        {doc.legalMentions}
      </footer>
    </div>
  )
}
