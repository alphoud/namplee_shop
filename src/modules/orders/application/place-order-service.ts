import { CartPricingService } from '@/modules/cart'
import type { CatalogReader } from '@/modules/catalog'
import { validateZoneSelection, type ShippingConfigReader } from '@/modules/fulfillment'
import type { InventoryRepository } from '@/modules/inventory'
import {
  normalizePromoCode,
  validatePromotionEligibility,
  type AppliedPromotionRule,
  type PromotionRecord,
  type PromotionRepository,
} from '@/modules/promotions'
import {
  domainError,
  err,
  Money,
  ok,
  parseBuyerPhone,
  parseSenegalRecipientPhone,
  type BotVerifier,
  type Clock,
  type DomainError,
  type IdGenerator,
  type RateLimiter,
  type Result,
  type UnitOfWork,
} from '@/modules/shared'
import {
  buildWhatsAppConfirmationUrl,
  computeOrderRequestFingerprint,
  generateConfirmationCredentials,
  hashIp,
} from '../domain/order-security'
import type { PlaceOrderInput, PlaceOrderOutput } from '../domain/order-types'
import type { OrderRepository } from '../ports/order-repository'

export interface PlaceOrderShopConfig {
  readonly orderNumberPrefix: string
  readonly confirmationWindowHours: number
  readonly maxUnconfirmedOrdersPerPhone: number
  readonly maxQtyPerLine: number
  readonly maxItemsPerOrder: number
  readonly vatRegistered: boolean
  readonly vatRateBps: number
  readonly settingsVersion?: string
  readonly primaryShopWhatsappE164: string
  readonly appBaseUrl: string
  readonly ipHashSalt: string
}

class RollbackWithDomainError extends Error {
  constructor(public readonly domainError: DomainError) {
    super(domainError.message)
  }
}

function isRetryablePgError(error: unknown): boolean {
  const code = (error as { code?: string })?.code
  return code === '40P01' || code === '40001' || code === '55P03'
}

export class PlaceOrderService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly orders: OrderRepository,
    private readonly inventory: InventoryRepository,
    private readonly catalog: CatalogReader,
    private readonly shipping: ShippingConfigReader,
    private readonly botVerifier: BotVerifier,
    private readonly rateLimiter: RateLimiter,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly promotions?: PromotionRepository,
  ) {}

  public async placeOrder(
    input: PlaceOrderInput,
    shopConfig: PlaceOrderShopConfig,
  ): Promise<Result<PlaceOrderOutput, DomainError>> {
    const isAdminChannel =
      input.channel === 'admin' || input.channel === 'phone' || input.channel === 'whatsapp'

    // 1. Anti-bot & rate limits (§8.3 étape 1, §12.4)
    const ipHashed = hashIp(input.clientIp, shopConfig.ipHashSalt)
    if (!isAdminChannel) {
      const botOk = await this.botVerifier.verify(input.turnstileToken ?? '', input.clientIp)
      if (!botOk) {
        return err(
          domainError(
            'BOT_CHECK_FAILED',
            'Vérification de sécurité échouée. Veuillez réessayer.',
          ),
        )
      }

      const hourLimit = await this.rateLimiter.consume(`order:ip:h:${ipHashed}`, 5, 3600)
      if (!hourLimit.allowed) {
        return err(
          domainError(
            'RATE_LIMITED',
            'Trop de tentatives de commande. Veuillez patienter avant de réessayer.',
            { retryAfterSec: hourLimit.retryAfterSec },
          ),
        )
      }
      const dayLimit = await this.rateLimiter.consume(`order:ip:d:${ipHashed}`, 10, 86400)
      if (!dayLimit.allowed) {
        return err(
          domainError(
            'RATE_LIMITED',
            'Limite quotidienne de commandes atteinte depuis cette connexion.',
            { retryAfterSec: dayLimit.retryAfterSec },
          ),
        )
      }
    }

    // 2. Validations métier d'entrée (BR-CMD-01..04)
    if (!input.buyerName.trim()) {
      return err(domainError('VALIDATION_ERROR', "Le nom de l'acheteur est obligatoire."))
    }
    if (!input.deliveryNeighborhood.trim() || !input.deliveryLandmark.trim()) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Le quartier et le point de repère sont obligatoires pour livrer efficacement.',
        ),
      )
    }
    if (input.giftMessage && input.giftMessage.length > 280) {
      return err(
        domainError('VALIDATION_ERROR', 'Le message cadeau ne peut pas dépasser 280 caractères.'),
      )
    }
    if (input.deliveryInstructions && input.deliveryInstructions.length > 500) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Les instructions de livraison ne peuvent pas dépasser 500 caractères.',
        ),
      )
    }
    if (!input.termsAccepted) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          "L'acceptation des CGV et de la politique de confidentialité est obligatoire.",
        ),
      )
    }
    if (input.payer === 'recipient' && input.paymentTiming !== 'on_delivery') {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Lorsque le destinataire paie, le règlement a lieu à la livraison (BR-CMD-04).',
        ),
      )
    }

    const buyerPhoneRes = parseBuyerPhone(input.buyerPhone)
    if (!buyerPhoneRes.ok) {
      return buyerPhoneRes
    }

    const recipientRawPhone = input.isForSomeoneElse
      ? (input.recipientPhone ?? '')
      : input.buyerPhone
    const recipientPhoneRes = parseSenegalRecipientPhone(recipientRawPhone)
    if (!recipientPhoneRes.ok) {
      return recipientPhoneRes
    }

    const recipientName = input.isForSomeoneElse
      ? (input.recipientName?.trim() ?? '')
      : input.buyerName.trim()
    if (!recipientName) {
      return err(domainError('VALIDATION_ERROR', 'Le nom du destinataire est obligatoire.'))
    }

    let recipientAltPhoneE164: string | null = null
    if (input.recipientAltPhone?.trim()) {
      const altRes = parseSenegalRecipientPhone(input.recipientAltPhone)
      if (!altRes.ok) return altRes
      recipientAltPhoneE164 = altRes.value.e164
    }

    // 3. Idempotence (§8.3 étape 2 — T-ORD-01 & T-ORD-02)
    const requestFingerprint = computeOrderRequestFingerprint({
      lines: input.lines,
      buyerPhoneE164: buyerPhoneRes.value.e164,
      recipientPhoneE164: recipientPhoneRes.value.e164,
      deliveryZoneId: input.deliveryZoneId,
      deliveryCommune: input.deliveryCommune,
      payer: input.payer,
      paymentMethod: input.paymentMethod,
      paymentTiming: input.paymentTiming,
      expectedTotalXof: input.expectedTotalXof,
      expectedQuoteHash: input.expectedQuoteHash,
    })

    const existingOrder = await this.orders.findByIdempotencyKey(input.idempotencyKey)
    if (existingOrder) {
      if (existingOrder.requestFingerprint === requestFingerprint) {
        const total = Money.of(existingOrder.totalXof)
        return ok({
          order: existingOrder,
          idempotentReplay: true,
          total,
          totalFormatted: total.format(),
        })
      }
      return err(
        domainError(
          'IDEMPOTENCY_KEY_REUSED',
          "Cette clé d'idempotence a déjà été utilisée pour une autre commande.",
        ),
      )
    }

    // 4. Réputation & anti-commandes fantômes (BR-CMD-06, BR-CNF-06 — T-CHK-01)
    const reputation = await this.orders.getContactReputation(buyerPhoneRes.value.e164)
    const riskFlags: string[] = []
    if (reputation?.blocked) {
      return err(
        domainError(
          'CONTACT_BLOCKED',
          'Impossible de finaliser en ligne pour ce numéro. Contactez-nous sur WhatsApp.',
        ),
      )
    }
    if (reputation?.requirePrepayment) {
      riskFlags.push('require_prepayment')
      if (input.paymentTiming !== 'before_dispatch') {
        return err(
          domainError(
            'VALIDATION_ERROR',
            'Un règlement avant expédition est requis pour ce numéro.',
          ),
        )
      }
    }

    if (!isAdminChannel) {
      const pendingCount = await this.orders.countPendingConfirmationByBuyerPhone(
        buyerPhoneRes.value.e164,
      )
      if (pendingCount >= shopConfig.maxUnconfirmedOrdersPerPhone) {
        return err(
          domainError(
            'TOO_MANY_PENDING_ORDERS',
            `Vous avez déjà ${pendingCount} commande(s) en attente de confirmation. Confirmez-les d'abord ou contactez-nous sur WhatsApp.`,
          ),
        )
      }
    }

    // 5. Validation zone & commune (BR-LIV-01 & BR-LIV-02 — T-CHK-02)
    const zone = await this.shipping.getZone(input.deliveryZoneId)
    const zoneValidation = validateZoneSelection(zone, input.deliveryCommune)
    if (!zoneValidation.ok) {
      return zoneValidation
    }

    // 6. Recalcul serveur du devis & contrôle quoteHash (§8.3 étape 4 — T-PRC-02)
    const variantIds = Array.from(new Set(input.lines.map((l) => l.variantId)))
    const sellableVariants = await this.catalog.getSellableVariants(variantIds)
    const variantsById = new Map(sellableVariants.map((v) => [v.variantId, v]))

    const now = this.clock.now()
    let promoRecord: PromotionRecord | null = null
    let appliedPromo: AppliedPromotionRule | null = null
    if (input.promoCode && input.promoCode.trim().length > 0) {
      if (!this.promotions) {
        return err(domainError('VALIDATION_ERROR', 'Les codes avantage ne sont pas activés.'))
      }
      const code = normalizePromoCode(input.promoCode)
      promoRecord = await this.promotions.findByCode(code)
      if (!promoRecord) {
        return err(domainError('NOT_FOUND', 'Code avantage introuvable.'))
      }
      const prelimSubtotal = input.lines.reduce((sum, l) => {
        const v = variantsById.get(l.variantId)
        return sum + (v ? v.price.amountXof * l.quantity : 0)
      }, 0)
      const prevRedemptions = await this.promotions.countRedemptionsByPhone(
        promoRecord.id,
        buyerPhoneRes.value.e164,
      )
      const promoCheck = validatePromotionEligibility(promoRecord, {
        now,
        subtotalXof: prelimSubtotal,
        customerRedemptionsCount: prevRedemptions,
      })
      if (!promoCheck.ok) {
        return promoCheck
      }
      appliedPromo = promoCheck.value
    }

    const quoteRes = CartPricingService.quote({
      requestedLines: input.lines,
      variantsById,
      zone: zoneValidation.value.zone,
      settings: {
        maxQtyPerLine: shopConfig.maxQtyPerLine,
        maxItemsPerOrder: shopConfig.maxItemsPerOrder,
        vatRegistered: shopConfig.vatRegistered,
        vatRateBps: shopConfig.vatRateBps,
        settingsVersion: shopConfig.settingsVersion,
      },
      promotion: appliedPromo,
    })
    if (!quoteRes.ok) {
      return quoteRes
    }

    const quote = quoteRes.value
    if (
      quote.quoteHash !== input.expectedQuoteHash ||
      quote.total.amountXof !== input.expectedTotalXof
    ) {
      return err(
        domainError(
          'PRICE_CHANGED',
          'Les tarifs ou frais de livraison ont changé. Veuillez vérifier le nouveau récapitulatif.',
          {
            newTotalXof: quote.total.amountXof,
            newQuoteHash: quote.quoteHash,
            subtotalXof: quote.subtotal.amountXof,
            discountXof: quote.discount.amountXof,
            shippingFeeXof: quote.shippingFee?.amountXof ?? 0,
          },
        ),
      )
    }

    // 7–9. Transaction atomique avec retentative sur deadlock/lock_timeout (§8.3)
    const confirmationExpiresAt = new Date(
      now.getTime() + shopConfig.confirmationWindowHours * 3600 * 1000,
    )
    const credentials = isAdminChannel ? null : generateConfirmationCredentials()

    const maxAttempts = 3
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const createdOrder = await this.uow.run(
          async (tx) => {
            const orderId = this.ids.uuidv7()
            const orderNumber = await this.orders.nextDocumentNumber(
              tx,
              'order',
              shopConfig.orderNumberPrefix,
              now.getUTCFullYear(),
              6,
            )

            const confirmUrl = credentials
              ? `${shopConfig.appBaseUrl.replace(/\/+$/, '')}/c/${orderNumber}?t=${encodeURIComponent(credentials.rawToken)}`
              : null

            const orderItems = quote.lines.map((l) => ({
              id: this.ids.uuidv7(),
              orderId,
              variantId: l.variantId,
              sku: l.sku,
              productName: l.productName,
              formatLabel: l.formatLabel,
              unitPriceXof: l.unitPrice.amountXof,
              quantity: l.quantity,
              lineTotalXof: l.lineTotal.amountXof,
            }))

            const consents: Array<{
              purpose: 'terms' | 'privacy' | 'marketing_email' | 'marketing_whatsapp'
              granted: boolean
              documentVersion: string | null
              ipHash: string | null
            }> = [
              {
                purpose: 'terms',
                granted: true,
                documentVersion: input.termsVersion,
                ipHash: ipHashed,
              },
              {
                purpose: 'privacy',
                granted: true,
                documentVersion: input.privacyVersion,
                ipHash: ipHashed,
              },
            ]
            if (input.marketingEmailOptIn) {
              consents.push({
                purpose: 'marketing_email',
                granted: true,
                documentVersion: input.privacyVersion,
                ipHash: ipHashed,
              })
            }
            if (input.marketingWhatsappOptIn) {
              consents.push({
                purpose: 'marketing_whatsapp',
                granted: true,
                documentVersion: input.privacyVersion,
                ipHash: ipHashed,
              })
            }

            const persisted = await this.orders.createOrderInTx(tx, {
              order: {
                id: orderId,
                orderNumber,
                channel: input.channel,
                customerUserId: input.customerUserId ?? null,
                locale: input.locale,
                status: isAdminChannel ? 'confirmed' : 'pending_confirmation',
                buyerName: input.buyerName.trim(),
                buyerPhoneE164: buyerPhoneRes.value.e164,
                buyerEmail: input.buyerEmail?.trim().toLowerCase() || null,
                buyerCountryCode: buyerPhoneRes.value.countryCode.slice(0, 2).toUpperCase(),
                buyerWhatsapp: input.buyerWhatsapp ?? true,
                isForSomeoneElse: input.isForSomeoneElse,
                isSurprise: Boolean(input.isSurprise),
                recipientName,
                recipientPhoneE164: recipientPhoneRes.value.e164,
                recipientAltPhoneE164,
                deliveryZoneId: zoneValidation.value.zone.id,
                deliveryZoneName: zoneValidation.value.zone.name,
                deliveryCommune: zoneValidation.value.normalizedCommune,
                deliveryNeighborhood: input.deliveryNeighborhood.trim(),
                deliveryLandmark: input.deliveryLandmark.trim(),
                deliveryAddressLine: input.deliveryAddressLine?.trim() || null,
                deliveryLat:
                  input.deliveryLat != null ? input.deliveryLat.toFixed(6) : null,
                deliveryLng:
                  input.deliveryLng != null ? input.deliveryLng.toFixed(6) : null,
                deliveryInstructions: input.deliveryInstructions?.trim() || null,
                preferredDeliverySlot: input.preferredDeliverySlot ?? 'anytime',
                giftMessage: input.giftMessage?.trim() || null,
                hidePricesOnSlip: Boolean(input.hidePricesOnSlip),
                buyerConfirmedAt: isAdminChannel ? now : null,
                buyerConfirmationMethod: isAdminChannel ? 'admin_created' : null,
                recipientConfirmedAt: isAdminChannel && !input.isForSomeoneElse ? now : null,
                recipientConfirmationMethod:
                  isAdminChannel && !input.isForSomeoneElse ? 'same_as_buyer' : null,
                confirmationExpiresAt,
                confirmationTokenHash: credentials?.tokenHash ?? null,
                confirmationCodeHash: credentials?.codeHash ?? null,
                payer: input.payer,
                paymentMethod: input.paymentMethod,
                paymentTiming: input.paymentTiming,
                paymentStatus: 'unpaid',
                subtotalXof: quote.subtotal.amountXof,
                discountXof: quote.discount.amountXof,
                shippingFeeXof: quote.shippingFee?.amountXof ?? 0,
                taxIncludedXof: quote.taxIncluded.amountXof,
                totalXof: quote.total.amountXof,
                pricingSnapshot: {
                  zoneCode: zoneValidation.value.zone.code,
                  feeXof: zoneValidation.value.zone.fee?.amountXof ?? 0,
                  freeThresholdXof:
                    zoneValidation.value.zone.freeShippingThreshold?.amountXof ?? null,
                  quoteHash: quote.quoteHash,
                  settingsVersion: shopConfig.settingsVersion ?? 'v1',
                  ...(promoRecord && quote.discount.amountXof > 0
                    ? {
                        promoCode: promoRecord.code,
                        promotionId: promoRecord.id,
                        discountXof: quote.discount.amountXof,
                      }
                    : {}),
                },
                termsVersion: input.termsVersion,
                privacyVersion: input.privacyVersion,
                acceptedTermsAt: now,
                idempotencyKey: input.idempotencyKey,
                requestFingerprint,
                clientIpHash: ipHashed,
                riskFlags,
                cancelReason: null,
                cancelNote: null,
                internalNotes: null,
                placedAt: now,
                confirmedAt: isAdminChannel ? now : null,
                dispatchedAt: null,
                deliveredAt: null,
                cancelledAt: null,
              },
              items: orderItems,
              cartId: input.cartId ?? null,
              consents,
              outboxEventType: isAdminChannel ? 'order.confirmed' : 'order.placed',
              outboxPayload: {
                orderId,
                orderNumber,
                buyerName: input.buyerName.trim(),
                buyerEmail: input.buyerEmail?.trim().toLowerCase() || null,
                buyerPhoneE164: buyerPhoneRes.value.e164,
                totalFormatted: quote.total.format(),
                confirmUrl,
                code: credentials?.rawCode ?? null,
                locale: input.locale,
              },
              actorType: isAdminChannel ? 'admin' : 'customer',
              actorId: isAdminChannel
                ? (input.createdByAdminId ?? null)
                : (input.customerUserId ?? null),
            })

            const reserveRes = await this.inventory.reserve(
              tx,
              orderId,
              quote.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
            )
            if (!reserveRes.ok) {
              throw new RollbackWithDomainError(reserveRes.error)
            }

            if (promoRecord && quote.discount.amountXof > 0 && this.promotions) {
              const txPhoneCount = await this.promotions.countRedemptionsByPhoneInTx(
                tx,
                promoRecord.id,
                buyerPhoneRes.value.e164,
              )
              if (txPhoneCount >= promoRecord.perCustomerLimit) {
                throw new RollbackWithDomainError(
                  domainError('VALIDATION_ERROR', 'Vous avez déjà utilisé ce code avantage.'),
                )
              }
              const redeemRes = await this.promotions.redeemInTx(tx, {
                redemptionId: this.ids.uuidv7(),
                promotionId: promoRecord.id,
                orderId,
                buyerPhoneE164: buyerPhoneRes.value.e164,
                customerUserId: input.customerUserId ?? null,
                discountXof: quote.discount.amountXof,
                now,
              })
              if (!redeemRes.ok) {
                throw new RollbackWithDomainError(redeemRes.error)
              }
            }

            return persisted
          },
          { lockTimeoutMs: 3000, statementTimeoutMs: 5000 },
        )

        const whatsappConfirmationUrl = credentials
          ? buildWhatsAppConfirmationUrl(
              shopConfig.primaryShopWhatsappE164,
              createdOrder.orderNumber,
              credentials.rawCode,
            )
          : undefined

        return ok({
          order: createdOrder,
          idempotentReplay: false,
          ...(credentials
            ? {
                confirmationToken: credentials.rawToken,
                confirmationCode: credentials.rawCode,
                whatsappConfirmationUrl,
              }
            : {}),
          total: quote.total,
          totalFormatted: quote.total.format(),
        })
      } catch (error) {
        if (error instanceof RollbackWithDomainError) {
          return err(error.domainError)
        }
        if (isRetryablePgError(error) && attempt < maxAttempts) {
          const jitterMs = 50 + Math.floor(Math.random() * 250)
          await new Promise((resolve) => setTimeout(resolve, jitterMs))
          continue
        }
        throw error
      }
    }

    return err(domainError('INTERNAL', 'Impossible de finaliser la commande pour le moment.'))
  }
}
