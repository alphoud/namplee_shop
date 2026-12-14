import Link from 'next/link'
import React from 'react'

export default function AtelierBanner() {
  return (
    <div
      style={{
        marginBottom: '1.5rem',
        padding: '1.25rem',
        borderRadius: '6px',
        border: '1px solid #e8b96a',
        backgroundColor: '#f7f2ea',
        color: '#221b24',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1rem',
      }}
    >
      <div>
        <strong style={{ fontSize: '1.1rem', color: '#3b2752', display: 'block' }}>
          Tableau de bord opérationnel « Atelier Namp&apos;lee »
        </strong>
        <span style={{ fontSize: '0.9rem', color: '#5a5060' }}>
          Commandes du jour, confirmations WhatsApp, livraisons internes / Yango, fabrication stock
          et caisse livreurs.
        </span>
      </div>
      <Link
        href="/admin/atelier"
        style={{
          padding: '0.75rem 1.25rem',
          borderRadius: '4px',
          backgroundColor: '#3b2752',
          color: '#f7f2ea',
          fontWeight: 500,
          textDecoration: 'none',
        }}
      >
        Ouvrir l&apos;Atelier →
      </Link>
    </div>
  )
}
