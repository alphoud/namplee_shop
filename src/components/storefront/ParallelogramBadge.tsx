import React from 'react'

export type BadgeTone = 'new' | 'out_of_stock' | 'low_stock' | 'in_stock' | 'price'

const TONE_CLASSES: Record<BadgeTone, string> = {
  new: 'bg-[var(--color-orchidee)] text-[var(--color-encre)]',
  out_of_stock: 'bg-[var(--color-alerte)] text-[var(--color-karite)]',
  low_stock: 'bg-[var(--color-aubergine)] text-[var(--color-karite)]',
  in_stock: 'bg-[var(--color-succes)] text-[var(--color-karite)]',
  price: 'bg-[var(--color-lin)] text-[var(--color-aubergine)] border border-[var(--color-fil-or)]',
}

export function ParallelogramBadge({
  tone,
  children,
  className = '',
}: {
  readonly tone: BadgeTone
  readonly children: React.ReactNode
  readonly className?: string
}) {
  return (
    <span
      className={`badge-parallelogram px-2.5 py-1 text-[13px] font-medium leading-tight tracking-wide ${TONE_CLASSES[tone]} ${className}`}
    >
      <span>{children}</span>
    </span>
  )
}

export function PriceTag({
  formattedPrice,
  compareAtFormatted,
  size = 'md',
}: {
  readonly formattedPrice: string
  readonly compareAtFormatted?: string | null
  readonly size?: 'sm' | 'md' | 'lg'
}) {
  const sizeClass =
    size === 'lg'
      ? 'text-2xl md:text-3xl'
      : size === 'sm'
        ? 'text-[15px]'
        : 'text-lg'

  return (
    <span className="inline-flex items-baseline gap-2">
      <span className={`font-display text-[var(--color-aubergine)] ${sizeClass}`}>
        {formattedPrice}
      </span>
      {compareAtFormatted && (
        <span className="text-sm text-[var(--color-encre-douce)] line-through">
          {compareAtFormatted}
        </span>
      )}
    </span>
  )
}
