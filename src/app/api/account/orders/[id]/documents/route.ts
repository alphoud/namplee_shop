import { NextResponse, type NextRequest } from 'next/server'
import { getContainer } from '@/config/container'
import { domainError, isUuid } from '@/modules/shared'
import { jsonError } from '../../../../_lib/http'

export const dynamic = 'force-dynamic'

/**
 * Liste les documents commerciaux (reçus, factures, avoirs) d'une commande appartenant
 * à la cliente authentifiée (contrôle anti-IDOR strict sur customerUserId).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  if (!isUuid(id)) {
    return jsonError(domainError('VALIDATION_ERROR', 'Identifiant commande invalide.'))
  }

  const container = getContainer()
  const session = await container.customerAuth.getSession(request.headers)
  if (!session) {
    return jsonError(domainError('UNAUTHORIZED', 'Connexion cliente requise.'))
  }

  const detailRes = await container.customerAccountService.getOrderDetail(session, id)
  if (!detailRes.ok) {
    return jsonError(detailRes.error)
  }

  const documents = await container.orderRepository.listCommercialDocuments(id)
  return NextResponse.json(
    {
      orderNumber: detailRes.value.orderNumber,
      documents: documents.map((d) => ({
        id: d.id,
        type: d.type,
        number: d.number,
        issuedAt: d.issuedAt.toISOString(),
        sellerSnapshot: d.sellerSnapshot,
        totalsSnapshot: d.totalsSnapshot,
        legalMentions: d.legalMentions,
      })),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
