import { domainError, err, ok, type DomainError, type Result, type TransactionContext } from '@/modules/shared'

export type LegalStatus =
  | 'individual_unregistered'
  | 'entreprise_individuelle'
  | 'suarl'
  | 'sarl'
  | 'sas'
  | 'gie'

export type CommercialDocumentType = 'order_receipt' | 'invoice' | 'credit_note' | 'delivery_slip'

export interface SellerLegalSnapshot {
  readonly legalStatus: LegalStatus
  readonly tradeName: string
  readonly legalName?: string | null
  readonly responsiblePersonName: string
  readonly addressLine?: string | null
  readonly city: string
  readonly country: string
  readonly phones: ReadonlyArray<string>
  readonly contactEmail?: string | null
  readonly rccm?: string | null
  readonly ninea?: string | null
  readonly vatRegistered: boolean
  readonly vatRateBps: number
  readonly receiptFooter?: string | null
  readonly invoiceFooter?: string | null
  readonly effectiveFrom?: Date | string | null
}

/**
 * §13.2 : Détermine si la bascule vers la facturation fiscale (FAC / AVO) est active
 * à la date `at` (statut immatriculé + NINEA + RCCM + date d'effet atteinte).
 */
export function isFormalBillingActive(seller: SellerLegalSnapshot, at: Date): boolean {
  if (seller.legalStatus === 'individual_unregistered') return false
  if (!seller.ninea || seller.ninea.trim().length === 0) return false
  if (!seller.rccm || seller.rccm.trim().length === 0) return false
  if (seller.effectiveFrom) {
    const eff =
      seller.effectiveFrom instanceof Date
        ? seller.effectiveFrom
        : new Date(seller.effectiveFrom)
    if (!Number.isNaN(eff.getTime()) && eff.getTime() > at.getTime()) {
      return false
    }
  }
  return true
}

function roundHalfUpDiv(numerator: number, denominator: number): number {
  return Math.floor((numerator + Math.floor(denominator / 2)) / denominator)
}

export interface DocumentOrderInput {
  readonly id: string
  readonly orderNumber: string
  readonly buyerName: string
  readonly buyerPhoneE164: string
  readonly buyerEmail: string | null
  readonly recipientName: string
  readonly recipientPhoneE164: string
  readonly deliveryZoneName: string
  readonly deliveryCommune: string
  readonly deliveryNeighborhood: string
  readonly deliveryLandmark: string
  readonly giftMessage: string | null
  readonly hidePricesOnSlip: boolean
  readonly isSurprise: boolean
  readonly subtotalXof: number
  readonly discountXof: number
  readonly shippingFeeXof: number
  readonly taxIncludedXof: number
  readonly totalXof: number
  readonly items: ReadonlyArray<{
    readonly sku: string
    readonly productName: string
    readonly formatLabel: string
    readonly unitPriceXof: number
    readonly quantity: number
    readonly lineTotalXof: number
  }>
}

export interface IssuedCommercialDocument {
  readonly id: string
  readonly orderId: string
  readonly type: CommercialDocumentType
  readonly number: string | null
  readonly issuedAt: Date
  readonly sellerSnapshot: Record<string, unknown>
  readonly buyerSnapshot: Record<string, unknown>
  readonly linesSnapshot: Record<string, unknown>[]
  readonly totalsSnapshot: Record<string, unknown>
  readonly legalMentions: string
}

export interface DeliverySlipView {
  readonly orderNumber: string
  readonly recipientName: string
  readonly recipientPhoneE164: string
  readonly deliveryLocation: string
  readonly landmark: string
  readonly isSurprise: boolean
  readonly giftMessage: string | null
  readonly hidePrices: boolean
  readonly items: ReadonlyArray<{
    readonly productName: string
    readonly formatLabel: string
    readonly quantity: number
    readonly unitPriceXof?: number
    readonly lineTotalXof?: number
  }>
  readonly totalXof?: number
}

export interface CommercialDocumentRepository {
  nextSequenceNumber(
    tx: TransactionContext,
    docType: 'receipt' | 'invoice' | 'credit_note',
    prefix: string,
    year: number,
  ): Promise<string>
  insertDocument(tx: TransactionContext, doc: IssuedCommercialDocument): Promise<void>
}

export class CommercialDocumentService {
  constructor(
    private readonly repo: CommercialDocumentRepository,
    private readonly nextId: () => string,
    private readonly now: () => Date,
  ) {}

  public async issueOrderReceipt(
    tx: TransactionContext,
    order: DocumentOrderInput,
    seller: SellerLegalSnapshot,
  ): Promise<Result<IssuedCommercialDocument, DomainError>> {
    const issuedAt = this.now()
    const number = await this.repo.nextSequenceNumber(tx, 'receipt', 'REC', issuedAt.getUTCFullYear())

    const doc: IssuedCommercialDocument = {
      id: this.nextId(),
      orderId: order.id,
      type: 'order_receipt',
      number,
      issuedAt,
      sellerSnapshot: {
        legal_status: seller.legalStatus,
        trade_name: seller.tradeName,
        legal_name: seller.legalName ?? null,
        responsible_person_name: seller.responsiblePersonName,
        city: seller.city,
        country: seller.country,
        phones: [...seller.phones],
        rccm: seller.rccm ?? null,
        ninea: seller.ninea ?? null,
      },
      buyerSnapshot: {
        name: order.buyerName,
        phone_e164: order.buyerPhoneE164,
        email: order.buyerEmail,
      },
      linesSnapshot: order.items.map((item) => ({
        sku: item.sku,
        product_name: item.productName,
        format_label: item.formatLabel,
        unit_price_xof: item.unitPriceXof,
        quantity: item.quantity,
        line_total_xof: item.lineTotalXof,
      })),
      totalsSnapshot: {
        currency: 'XOF',
        subtotal_xof: order.subtotalXof,
        discount_xof: order.discountXof,
        shipping_fee_xof: order.shippingFeeXof,
        tax_included_xof: order.taxIncludedXof,
        total_xof: order.totalXof,
      },
      legalMentions:
        seller.receiptFooter ??
        `Reçu de commande — ${seller.tradeName} (${seller.city}, Sénégal). Document non constitutif d'une facture fiscale tant que l'entreprise n'est pas immatriculée.`,
    }

    await this.repo.insertDocument(tx, doc)
    return ok(doc)
  }

  /**
   * T-LEG-01 (§13.2) :
   * Garde domaine interdisant toute émission de facture tant que l'entreprise
   * est en individual_unregistered ou dépourvue de NINEA.
   */
  public async issueInvoice(
    tx: TransactionContext,
    order: DocumentOrderInput,
    seller: SellerLegalSnapshot,
  ): Promise<Result<IssuedCommercialDocument, DomainError>> {
    const issuedAt = this.now()
    if (
      seller.legalStatus === 'individual_unregistered' ||
      !seller.ninea ||
      seller.ninea.trim().length === 0
    ) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          "Émission de facture impossible tant que le statut juridique n'est pas immatriculé avec un NINEA valide (§13.2).",
        ),
      )
    }

    if (seller.effectiveFrom) {
      const eff =
        seller.effectiveFrom instanceof Date
          ? seller.effectiveFrom
          : new Date(seller.effectiveFrom)
      if (!Number.isNaN(eff.getTime()) && eff.getTime() > issuedAt.getTime()) {
        return err(
          domainError(
            'VALIDATION_ERROR',
            "Émission de facture impossible avant la date d'effet d'immatriculation (§13.2).",
          ),
        )
      }
    }

    const number = await this.repo.nextSequenceNumber(tx, 'invoice', 'FAC', issuedAt.getUTCFullYear())

    const doc: IssuedCommercialDocument = {
      id: this.nextId(),
      orderId: order.id,
      type: 'invoice',
      number,
      issuedAt,
      sellerSnapshot: {
        legal_status: seller.legalStatus,
        trade_name: seller.tradeName,
        legal_name: seller.legalName ?? seller.tradeName,
        responsible_person_name: seller.responsiblePersonName,
        address_line: seller.addressLine ?? null,
        city: seller.city,
        country: seller.country,
        phones: [...seller.phones],
        rccm: seller.rccm ?? null,
        ninea: seller.ninea.trim(),
        vat_registered: seller.vatRegistered,
        vat_rate_bps: seller.vatRateBps,
      },
      buyerSnapshot: {
        name: order.buyerName,
        phone_e164: order.buyerPhoneE164,
        email: order.buyerEmail,
      },
      linesSnapshot: order.items.map((item) => ({
        sku: item.sku,
        product_name: item.productName,
        format_label: item.formatLabel,
        unit_price_xof: item.unitPriceXof,
        quantity: item.quantity,
        line_total_xof: item.lineTotalXof,
      })),
      totalsSnapshot: {
        currency: 'XOF',
        subtotal_xof: order.subtotalXof,
        discount_xof: order.discountXof,
        shipping_fee_xof: order.shippingFeeXof,
        tax_included_xof: order.taxIncludedXof,
        total_xof: order.totalXof,
      },
      legalMentions:
        seller.invoiceFooter ??
        `${seller.legalName ?? seller.tradeName} — NINEA : ${seller.ninea.trim()}${seller.rccm ? ` — RCCM : ${seller.rccm}` : ''}.`,
    }

    await this.repo.insertDocument(tx, doc)
    return ok(doc)
  }

  /**
   * §13.2 : Émission d'un avoir fiscal (AVO-AAAA-NNNNN) après immatriculation (NINEA + RCCM).
   */
  public async issueCreditNote(
    tx: TransactionContext,
    input: {
      readonly order: DocumentOrderInput
      readonly seller: SellerLegalSnapshot
      readonly refundAmountXof: number
      readonly reason: string
      readonly originalInvoiceNumber?: string | null
    },
  ): Promise<Result<IssuedCommercialDocument, DomainError>> {
    const issuedAt = this.now()
    if (!isFormalBillingActive(input.seller, issuedAt)) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          "Émission d'avoir impossible tant que l'entreprise n'est pas immatriculée (NINEA, RCCM et date d'effet requis — §13.2).",
        ),
      )
    }

    if (
      !Number.isSafeInteger(input.refundAmountXof) ||
      input.refundAmountXof <= 0 ||
      input.refundAmountXof > input.order.totalXof
    ) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          `Le montant de l'avoir doit être compris entre 1 et ${input.order.totalXof} F CFA.`,
        ),
      )
    }

    const trimmedReason = input.reason.trim()
    if (trimmedReason.length < 3) {
      return err(domainError('VALIDATION_ERROR', "Le motif de l'avoir est obligatoire."))
    }

    const number = await this.repo.nextSequenceNumber(
      tx,
      'credit_note',
      'AVO',
      issuedAt.getUTCFullYear(),
    )

    const taxRefundedXof =
      input.seller.vatRegistered && input.seller.vatRateBps > 0
        ? roundHalfUpDiv(
            input.refundAmountXof * input.seller.vatRateBps,
            10_000 + input.seller.vatRateBps,
          )
        : 0

    const doc: IssuedCommercialDocument = {
      id: this.nextId(),
      orderId: input.order.id,
      type: 'credit_note',
      number,
      issuedAt,
      sellerSnapshot: {
        legal_status: input.seller.legalStatus,
        trade_name: input.seller.tradeName,
        legal_name: input.seller.legalName ?? input.seller.tradeName,
        responsible_person_name: input.seller.responsiblePersonName,
        address_line: input.seller.addressLine ?? null,
        city: input.seller.city,
        country: input.seller.country,
        phones: [...input.seller.phones],
        rccm: input.seller.rccm?.trim() ?? null,
        ninea: input.seller.ninea?.trim() ?? null,
        vat_registered: input.seller.vatRegistered,
        vat_rate_bps: input.seller.vatRateBps,
      },
      buyerSnapshot: {
        name: input.order.buyerName,
        phone_e164: input.order.buyerPhoneE164,
        email: input.order.buyerEmail,
      },
      linesSnapshot: input.order.items.map((item) => ({
        sku: item.sku,
        product_name: item.productName,
        format_label: item.formatLabel,
        unit_price_xof: item.unitPriceXof,
        quantity: item.quantity,
        line_total_xof: item.lineTotalXof,
      })),
      totalsSnapshot: {
        currency: 'XOF',
        refund_amount_xof: input.refundAmountXof,
        tax_refunded_xof: taxRefundedXof,
        original_order_total_xof: input.order.totalXof,
        original_invoice_number: input.originalInvoiceNumber ?? null,
        reason: trimmedReason,
      },
      legalMentions:
        input.seller.invoiceFooter ??
        `Avoir fiscal — ${input.seller.legalName ?? input.seller.tradeName} — NINEA : ${input.seller.ninea?.trim() ?? ''} — RCCM : ${input.seller.rccm?.trim() ?? ''}.`,
    }

    await this.repo.insertDocument(tx, doc)
    return ok(doc)
  }

  /**
   * BR-CMD-03 : Masque strictement tous les prix et totaux sur le bon de livraison
   * lorsque hidePricesOnSlip est activé (commande cadeau diaspora).
   */
  public static buildDeliverySlip(order: DocumentOrderInput): DeliverySlipView {
    return {
      orderNumber: order.orderNumber,
      recipientName: order.recipientName,
      recipientPhoneE164: order.recipientPhoneE164,
      deliveryLocation: `${order.deliveryCommune} — ${order.deliveryNeighborhood} (${order.deliveryZoneName})`,
      landmark: order.deliveryLandmark,
      isSurprise: order.isSurprise,
      giftMessage: order.giftMessage,
      hidePrices: order.hidePricesOnSlip,
      items: order.items.map((item) =>
        order.hidePricesOnSlip
          ? {
              productName: item.productName,
              formatLabel: item.formatLabel,
              quantity: item.quantity,
            }
          : {
              productName: item.productName,
              formatLabel: item.formatLabel,
              quantity: item.quantity,
              unitPriceXof: item.unitPriceXof,
              lineTotalXof: item.lineTotalXof,
            },
      ),
      ...(order.hidePricesOnSlip ? {} : { totalXof: order.totalXof }),
    }
  }
}
