import React from 'react'

/**
 * Visuel éditorial minimaliste sur fond lin (#EDE5D8) en attendant les photos studio (§14.7).
 * Aucune personne/main générée, aucun dégradé criard : pot épuré avec couvercle doré et monogramme.
 */
export function ProductVisualPlaceholder({
  productName,
  packaging = 'glass_jar',
  desaturated = false,
  className = '',
}: {
  readonly productName: string
  readonly packaging?: string
  readonly desaturated?: boolean
  readonly className?: string
}) {
  const isGlass = packaging.includes('glass') || packaging.includes('verre')
  return (
    <div
      className={`relative flex aspect-[4/5] w-full items-center justify-center overflow-hidden rounded-[6px] bg-[var(--color-lin)] ${desaturated ? 'saturate-[0.7] opacity-85' : ''} ${className}`}
      role="img"
      aria-label={productName}
    >
      <svg
        viewBox="0 0 320 400"
        className="h-full w-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect width="320" height="400" fill="#EDE5D8" />
        {/* Socle pierre subtil */}
        <ellipse cx="160" cy="316" rx="88" ry="12" fill="#D9CEBD" />
        {/* Corps du pot */}
        <rect
          x="92"
          y="148"
          width="136"
          height="164"
          rx={isGlass ? 16 : 10}
          fill="#F7F2EA"
          stroke="#D9CEBD"
          strokeWidth="1.5"
        />
        {/* Couvercle doré (rappel fil d'or) ou ivoire */}
        <rect
          x="86"
          y="118"
          width="148"
          height="32"
          rx="6"
          fill={isGlass ? '#E8B96A' : '#EFE9DE'}
          stroke={isGlass ? '#C99848' : '#D9CEBD'}
          strokeWidth="1.5"
        />
        <line x1="94" y1="134" x2="226" y2="134" stroke="#F7F2EA" strokeOpacity="0.6" strokeWidth="1" />
        {/* Étiquette parallélogramme Namp'lee sur le pot */}
        <path
          d="M126 206H198C201 206 203 209 201 212L189 238C188 240 185 242 182 242H122C119 242 117 239 119 236L129 210C130 207 133 206 136 206Z"
          fill="#9670D4"
        />
        <text
          x="141"
          y="232"
          fill="#F7F2EA"
          fontFamily="var(--font-display), Georgia, serif"
          fontStyle="italic"
          fontWeight="600"
          fontSize="24"
        >
          lee
        </text>
        {/* Filet doré discret */}
        <line x1="112" y1="274" x2="208" y2="274" stroke="#E8B96A" strokeWidth="1" />
        <text
          x="160"
          y="293"
          textAnchor="middle"
          fill="#5A5060"
          fontFamily="var(--font-text), sans-serif"
          fontSize="11"
          letterSpacing="1.6"
        >
          DAKAR · FAIT MAIN
        </text>
      </svg>
    </div>
  )
}
