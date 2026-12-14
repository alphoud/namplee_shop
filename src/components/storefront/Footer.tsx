import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { NampleeBadgeLogo } from './NampleeBadgeLogo'
import { WolofPhrase } from './WolofPhrase'

export async function Footer({
  phones = ['+221 76 021 00 00', '+221 78 192 71 71'],
  openingHours,
}: {
  readonly phones?: ReadonlyArray<string>
  readonly openingHours?: string | null
}) {
  const t = await getTranslations('footer')
  const tNav = await getTranslations('nav')
  const tBrand = await getTranslations('brand')

  return (
    <footer className="mt-20 border-t border-[var(--color-fil-or)] bg-[var(--color-lin)]">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 md:grid-cols-4 md:px-6">
        <div className="space-y-4">
          <NampleeBadgeLogo height={38} showWordmark ariaLabel={tBrand('logoAriaLabel')} />
          <p className="text-sm text-[var(--color-encre-douce)]">{tBrand('tagline')}</p>
          <p className="font-display text-lg text-[var(--color-aubergine)]">
            <WolofPhrase>{t('goodbyeWolof')}</WolofPhrase>
          </p>
        </div>

        <div>
          <h3 className="text-xs font-medium uppercase tracking-widest text-[var(--color-encre-douce)]">
            {t('shopHeading')}
          </h3>
          <ul className="mt-3 space-y-2 text-[15px]">
            <li>
              <Link href="/boutique" className="hover:text-[var(--color-aubergine)] hover:underline">
                {tNav('shop')}
              </Link>
            </li>
            <li>
              <Link href="/journal" className="hover:text-[var(--color-aubergine)] hover:underline">
                {tNav('journal')}
              </Link>
            </li>
            <li>
              <Link href="/notre-histoire" className="hover:text-[var(--color-aubergine)] hover:underline">
                {tNav('story')}
              </Link>
            </li>
            <li>
              <Link href="/suivi" className="hover:text-[var(--color-aubergine)] hover:underline">
                {tNav('track')}
              </Link>
            </li>
            <li>
              <Link href="/faq" className="hover:text-[var(--color-aubergine)] hover:underline">
                {tNav('faq')}
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-medium uppercase tracking-widest text-[var(--color-encre-douce)]">
            {t('infoHeading')}
          </h3>
          <ul className="mt-3 space-y-2 text-[15px]">
            <li>
              <Link href="/livraison-retours" className="hover:text-[var(--color-aubergine)] hover:underline">
                {t('deliveryReturns')}
              </Link>
            </li>
            <li>
              <Link href="/mentions-legales" className="hover:text-[var(--color-aubergine)] hover:underline">
                {t('mentions')}
              </Link>
            </li>
            <li>
              <Link href="/cgv" className="hover:text-[var(--color-aubergine)] hover:underline">
                {t('cgv')}
              </Link>
            </li>
            <li>
              <Link href="/confidentialite" className="hover:text-[var(--color-aubergine)] hover:underline">
                {t('privacy')}
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-medium uppercase tracking-widest text-[var(--color-encre-douce)]">
            {t('contactHeading')}
          </h3>
          <p className="mt-3 text-sm text-[var(--color-encre)]">{t('zonesSummary')}</p>
          <p className="mt-1 text-sm text-[var(--color-encre-douce)]">
            {openingHours || t('hours')}
          </p>
          <ul className="mt-3 space-y-1 text-sm font-medium text-[var(--color-aubergine)]">
            {phones.map((phone) => {
              const digits = phone.replace(/\D/g, '')
              return (
                <li key={phone}>
                  <a
                    href={`https://wa.me/${digits}`}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:underline"
                  >
                    WhatsApp · {phone}
                  </a>
                </li>
              )
            })}
          </ul>
        </div>
      </div>

      <div className="border-t border-[var(--color-pierre)] px-4 py-4 text-center text-xs text-[var(--color-encre-douce)]">
        © {new Date().getUTCFullYear()} Namp&apos;lee · Dakar, Sénégal
      </div>
    </footer>
  )
}
