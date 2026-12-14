import { notFound } from 'next/navigation'
import React from 'react'
import { OrderDetailClient } from '@/components/atelier/OrderDetailClient'
import { isUuid } from '@/modules/shared'

export const dynamic = 'force-dynamic'

export default async function AtelierOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  if (!isUuid(id)) notFound()
  return <OrderDetailClient orderId={id} />
}
