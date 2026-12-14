import React from 'react'

export interface NampleeBadgeLogoProps {
  readonly height?: number
  readonly className?: string
  readonly showWordmark?: boolean
  readonly ariaLabel?: string
}

/**
 * Badge Namp'lee fidèle au nouveau logo (§14.2 & §14.8) :
 * parallélogramme arrondi violet (#9670D4), deux feuilles orchidée (#E66BB0),
 * trois envolées traversées d'un fil d'or (#E8B96A), et monogramme « lee »
 * réellement ajouré par masque SVG afin que le fond karité (#F7F2EA) apparaisse à travers.
 */
export function NampleeBadgeLogo({
  height = 40,
  className = '',
  showWordmark = false,
  ariaLabel = "Namp'lee — retour à l'accueil",
}: NampleeBadgeLogoProps) {
  const maskId = React.useId()
  const width = Math.round((height * 124) / 96)

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`} aria-label={ariaLabel}>
      <svg
        width={width}
        height={height}
        viewBox="0 0 124 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-hidden={showWordmark ? 'true' : undefined}
        aria-label={showWordmark ? undefined : ariaLabel}
      >
        <defs>
          <mask id={maskId}>
            <rect width="124" height="96" fill="white" />
            <text
              x="25"
              y="76"
              fill="black"
              fontFamily="var(--font-display), Georgia, serif"
              fontStyle="italic"
              fontWeight="700"
              fontSize="36"
              letterSpacing="-1.5"
            >
              lee
            </text>
          </mask>
        </defs>

        {/* Trois envolées (violet, orchidée, fil d'or 1px) */}
        <path
          d="M107 43C94 26 68 18 34 22C58 29 82 36 104 45Z"
          fill="#9670D4"
        />
        <path
          d="M108 42C97 22 76 11 52 9C71 21 88 31 106 43Z"
          fill="#E66BB0"
        />
        <path
          d="M109 42C102 22 93 11 81 5C91 17 100 28 107 43Z"
          fill="#9670D4"
        />
        <path
          d="M108 43C98 28 84 19 67 14"
          stroke="#E8B96A"
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Parallélogramme arrondi violet avec monogramme « lee » ajouré */}
        <path
          d="M36 44H105C110 44 113 49 110 54L92 86C90 90 86 92 82 92H17C12 92 9 87 12 82L28 50C30 46 33 44 36 44Z"
          fill="#9670D4"
          mask={`url(#${maskId})`}
        />

        {/* Deux feuilles orchidée */}
        <path
          d="M77 56C72 49 65 48 61 50C65 55 71 58 77 56Z"
          fill="#E66BB0"
        />
        <path
          d="M78 57C85 52 94 53 98 58C92 64 83 64 78 57Z"
          fill="#E66BB0"
        />
      </svg>

      {showWordmark && (
        <span className="font-display text-xl tracking-tight text-[var(--color-aubergine)]">
          NAMP&apos;<span className="italic">lee</span>
        </span>
      )}
    </span>
  )
}
