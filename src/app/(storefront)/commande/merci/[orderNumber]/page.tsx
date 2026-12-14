import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import {
  ORDER_RECEIPT_COOKIE_NAME,
  verifyOrderReceiptCookie,
} from '@/app/api/_lib/http'
import { PostPurchaseSignupCard } from '@/components/storefront/PostPurchaseSignupCard'
import { WolofPhrase } from '@/components/storefront/WolofPhrase'
import { getContainer } from '@/config/container'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Commande enregistrée',
  robots: { index: false, follow: false },
}

export default async function ThankYouPage({
  params,
}: {
  params: Promise<{ orderNumber: string }>
}) {
  const { orderNumber } = await params
  const [t, cookieStore, reqHeaders] = await Promise.all([
    getTranslations('thankYou'),
    cookies(),
    headers(),
  ])
  const session = await getContainer().customerAuth.getSession(reqHeaders)
  const receipt = verifyOrderReceiptCookie(
    cookieStore.get(ORDER_RECEIPT_COOKIE_NAME)?.value,
    orderNumber,
  )

  if (!receipt) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14">
        <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-8 space-y-4">
          <h1 className="font-display text-3xl text-[var(--color-aubergine)]">
            {t('protectedTitle')} · {orderNumber}
          </h1>
          <p className="text-base text-[var(--color-encre-douce)]">{t('protectedBody')}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/suivi"
              className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-sm font-medium text-[var(--color-karite)]"
            >
              {t('trackLink')}
            </Link>
            <Link
              href="/boutique"
              className="touch-target inline-flex items-center justify-center rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-6 py-3 text-sm font-medium text-[var(--color-encre)]"
            >
              {t('backToShop')}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const confirmLink = receipt.confirmationToken
    ? `/c/${encodeURIComponent(receipt.orderNumber)}?t=${encodeURIComponent(receipt.confirmationToken)}`
    : null

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 md:py-16">
      <div className="space-y-6 rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-karite)] p-6 md:p-8">
        <div>
          <p className="font-display text-2xl text-[var(--color-aubergine)]">
            <WolofPhrase>{t('wolof')}</WolofPhrase>
          </p>
          <h1 className="font-display mt-1 text-3xl text-[var(--color-encre)] md:text-4xl">
            {t('title')}
          </h1>
          <p className="mt-2 text-sm text-[var(--color-encre-douce)]">
            {t('orderNumberLabel')} :{' '}
            <strong data-testid="merci-order-number" className="text-[var(--color-aubergine)]">
              {receipt.orderNumber}
            </strong>{' '}
            · <strong>{receipt.totalFormatted}</strong>
          </p>
        </div>

        {/* Encadré confirmation obligatoire 24h (§9.1.6) */}
        <div className="rounded-[6px] border border-[var(--color-aubergine)] bg-[var(--color-lin)] p-5 space-y-4">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
            {t('nextStepTitle')}
          </h2>
          <p className="text-sm text-[var(--color-encre)]">{t('nextStepBody')}</p>

          {receipt.confirmationCode && (
            <p className="text-sm">
              {t('codeLabel')} :{' '}
              <span
                data-testid="merci-confirmation-code"
                className="badge-parallelogram ml-2 bg-[var(--color-aubergine)] px-3 py-1 text-base font-medium text-[var(--color-karite)]"
              >
                <span>{receipt.confirmationCode}</span>
              </span>
            </p>
          )}

          <div className="flex flex-col gap-3 sm:flex-row">
            {receipt.whatsappConfirmationUrl && (
              <a
                href={receipt.whatsappConfirmationUrl}
                target="_blank"
                rel="noreferrer"
                data-testid="merci-whatsapp-cta"
                className="touch-target flex-1 inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3.5 text-base font-medium text-[var(--color-karite)]"
              >
                {t('whatsappCta')}
              </a>
            )}
            {confirmLink && (
              <Link
                href={confirmLink}
                data-testid="merci-direct-confirm-link"
                className="touch-target inline-flex items-center justify-center rounded-[4px] border border-[var(--color-aubergine)] bg-[var(--color-karite)] px-5 py-3.5 text-sm font-medium text-[var(--color-aubergine)]"
              >
                Confirmer sur cette page
              </Link>
            )}
          </div>

          <p className="text-xs text-[var(--color-encre-douce)]">{t('emailHint')}</p>
        </div>

        {receipt.isForSomeoneElse && (
          <p className="rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-4 py-3 text-sm text-[var(--color-encre)]">
            {t('giftNotice', { recipientFirstName: receipt.recipientFirstName })}
          </p>
        )}

        {!session && receipt.buyerPhoneE164 && (
          <PostPurchaseSignupCard
            orderNumber={receipt.orderNumber}
            initialName={receipt.buyerName ?? receipt.buyerFirstName}
            initialPhoneE164={receipt.buyerPhoneE164}
            initialEmail={receipt.buyerEmail ?? null}
          />
        )}

        <div className="flex flex-wrap gap-4 border-t border-[var(--color-pierre)] pt-4 text-sm">
          <Link href="/suivi" className="font-medium text-[var(--color-aubergine)] underline">
            {t('trackLink')}
          </Link>
          <Link href="/boutique" className="text-[var(--color-encre-douce)] underline">
            {t('backToShop')}
          </Link>
        </div>
      </div>
    </div>
  )
}
