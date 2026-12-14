import type { CartService, CartView, PricingSettings } from '@/modules/cart'
import type { CatalogReader } from '@/modules/catalog'
import { validateZoneSelection, type ShippingConfigReader } from '@/modules/fulfillment'
import type { InventoryRepository } from '@/modules/inventory'
import {
  domainError,
  err,
  ok,
  parseBuyerPhone,
  parseSenegalRecipientPhone,
  type Clock,
  type DomainError,
  type IdGenerator,
  type Locale,
  type RateLimiter,
  type Result,
  type UnitOfWork,
} from '@/modules/shared'
import type {
  CustomerAccountOverview,
  CustomerDataExport,
  CustomerOrderDetail,
  CustomerOrderSummary,
  CustomerProfile,
  CustomerSession,
  ReorderSkippedLine,
  SavedRecipient,
  UpsertSavedRecipientInput,
} from '../domain/account-types'
import { validateCustomerPassword } from '../domain/password-policy'
import type { AccountRepository } from '../ports/account-repository'
import type { AuthMutationOutcome, AuthSignOutOutcome, CustomerAuthPort } from '../ports/customer-auth-port'

const LOGIN_RATE_LIMIT_MAX = 5
const LOGIN_RATE_LIMIT_WINDOW_SEC = 15 * 60

export interface RegisterCustomerInput {
  readonly name: string
  readonly phone: string
  readonly email?: string | null
  readonly password: string
  readonly locale?: Locale
  readonly marketingEmailOptIn?: boolean
  readonly marketingWhatsappOptIn?: boolean
  readonly guestCartTokenHash?: string | null
  readonly linkOrderNumber?: string | null
  readonly maxQtyPerLine?: number
  readonly ipHash?: string | null
  readonly requestHeaders?: Headers
}

export interface RegisterCustomerOutcome extends AuthMutationOutcome {
  readonly profile: CustomerProfile
  readonly linkedOrder: boolean
}

export interface LoginCustomerInput {
  readonly phone: string
  readonly password: string
  readonly locale?: Locale
  readonly guestCartTokenHash?: string | null
  readonly maxQtyPerLine?: number
  readonly clientIpKey: string
  readonly requestHeaders?: Headers
}

export interface ReorderOutcome {
  readonly cart: CartView
  readonly addedCount: number
  readonly skippedLines: ReadonlyArray<ReorderSkippedLine>
}

export class CustomerAccountService {
  constructor(
    private readonly auth: CustomerAuthPort,
    private readonly accounts: AccountRepository,
    private readonly cartService: CartService,
    private readonly catalog: CatalogReader,
    private readonly inventory: InventoryRepository,
    private readonly shipping: ShippingConfigReader,
    private readonly uow: UnitOfWork,
    private readonly rateLimiter: RateLimiter,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  public async register(
    input: RegisterCustomerInput,
  ): Promise<Result<RegisterCustomerOutcome, DomainError>> {
    const trimmedName = input.name.trim()
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      return err(
        domainError('VALIDATION_ERROR', 'Veuillez indiquer votre nom complet (2 à 120 caractères).', {
          field: 'name',
        }),
      )
    }

    const phoneRes = parseBuyerPhone(input.phone)
    if (!phoneRes.ok) {
      return err(
        domainError('VALIDATION_ERROR', 'Numéro de téléphone invalide (format international).', {
          field: 'phone',
        }),
      )
    }

    const pwdRes = validateCustomerPassword(input.password)
    if (!pwdRes.ok) return pwdRes

    const cleanEmail = input.email?.trim() ? input.email.trim().toLowerCase() : null
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return err(domainError('VALIDATION_ERROR', 'Adresse email invalide.', { field: 'email' }))
    }

    const authRes = await this.auth.registerWithPhone({
      name: trimmedName,
      phoneE164: phoneRes.value.e164,
      email: cleanEmail,
      password: pwdRes.value,
      requestHeaders: input.requestHeaders,
    })
    if (!authRes.ok) return authRes

    const locale: Locale = input.locale ?? 'fr'
    const profile = await this.accounts.ensureProfile({
      userId: authRes.value.session.userId,
      preferredLocale: locale,
      marketingEmailOptIn: Boolean(input.marketingEmailOptIn),
      marketingWhatsappOptIn: Boolean(input.marketingWhatsappOptIn),
    })

    const now = this.clock.now()
    if (input.marketingEmailOptIn || input.marketingWhatsappOptIn) {
      await this.uow.run(async (tx) => {
        if (input.marketingEmailOptIn) {
          await this.accounts.recordConsent(tx, {
            id: this.ids.uuidv7(),
            userId: authRes.value.session.userId,
            purpose: 'marketing_email',
            granted: true,
            ipHash: input.ipHash ?? null,
            createdAt: now,
          })
        }
        if (input.marketingWhatsappOptIn) {
          await this.accounts.recordConsent(tx, {
            id: this.ids.uuidv7(),
            userId: authRes.value.session.userId,
            purpose: 'marketing_whatsapp',
            granted: true,
            ipHash: input.ipHash ?? null,
            createdAt: now,
          })
        }
      })
    }

    let linkedOrder = false
    if (input.linkOrderNumber) {
      linkedOrder = await this.accounts.linkGuestOrderToCustomer({
        userId: authRes.value.session.userId,
        orderNumber: input.linkOrderNumber.trim(),
        buyerPhoneE164: phoneRes.value.e164,
      })
    }

    if (input.guestCartTokenHash) {
      await this.cartService.mergeGuestCart({
        guestTokenHash: input.guestCartTokenHash,
        customerUserId: authRes.value.session.userId,
        locale,
        maxQtyPerLine: input.maxQtyPerLine ?? 10,
      })
    }

    return ok({
      session: authRes.value.session,
      setCookieHeaders: authRes.value.setCookieHeaders,
      profile,
      linkedOrder,
    })
  }

  public async login(
    input: LoginCustomerInput,
  ): Promise<Result<AuthMutationOutcome, DomainError>> {
    const phoneRes = parseBuyerPhone(input.phone)
    const normalizedPhone = phoneRes.ok ? phoneRes.value.e164 : input.phone.trim()

    const rateKey = `auth:login:${input.clientIpKey}:${normalizedPhone}`
    const rate = await this.rateLimiter.consume(
      rateKey,
      LOGIN_RATE_LIMIT_MAX,
      LOGIN_RATE_LIMIT_WINDOW_SEC,
    )
    if (!rate.allowed) {
      return err(
        domainError(
          'RATE_LIMITED',
          'Trop de tentatives de connexion. Réessayez dans quelques minutes.',
          { retryAfterSec: rate.retryAfterSec },
        ),
      )
    }

    if (!phoneRes.ok || !input.password) {
      return err(domainError('UNAUTHORIZED', 'Identifiants incorrects.'))
    }

    const authRes = await this.auth.loginWithPhone({
      phoneE164: phoneRes.value.e164,
      password: input.password,
      requestHeaders: input.requestHeaders,
    })
    if (!authRes.ok) {
      return err(domainError('UNAUTHORIZED', 'Identifiants incorrects.'))
    }

    const locale: Locale = input.locale ?? 'fr'
    await this.accounts.ensureProfile({
      userId: authRes.value.session.userId,
      preferredLocale: locale,
    })

    if (input.guestCartTokenHash) {
      await this.cartService.mergeGuestCart({
        guestTokenHash: input.guestCartTokenHash,
        customerUserId: authRes.value.session.userId,
        locale,
        maxQtyPerLine: input.maxQtyPerLine ?? 10,
      })
    }

    return ok(authRes.value)
  }

  public async logout(requestHeaders: Headers): Promise<Result<AuthSignOutOutcome, DomainError>> {
    return this.auth.logout(requestHeaders)
  }

  public async getSession(requestHeaders: Headers): Promise<CustomerSession | null> {
    return this.auth.getSession(requestHeaders)
  }

  public async getOverview(
    session: CustomerSession,
  ): Promise<Result<CustomerAccountOverview, DomainError>> {
    const profile = await this.accounts.ensureProfile({
      userId: session.userId,
      preferredLocale: 'fr',
    })

    return ok({
      user: {
        id: session.userId,
        name: session.name,
        phoneE164: session.phoneE164,
        email: session.email,
      },
      profile,
    })
  }

  public async updatePreferences(
    session: CustomerSession,
    input: {
      readonly preferredLocale?: Locale
      readonly marketingEmailOptIn?: boolean
      readonly marketingWhatsappOptIn?: boolean
      readonly ipHash?: string | null
    },
  ): Promise<Result<CustomerProfile, DomainError>> {
    const current = await this.accounts.ensureProfile({
      userId: session.userId,
      preferredLocale: 'fr',
    })

    const nextLocale: Locale = input.preferredLocale ?? current.preferredLocale
    const nextEmailOptIn =
      input.marketingEmailOptIn !== undefined
        ? input.marketingEmailOptIn
        : current.marketingEmailOptIn
    const nextWaOptIn =
      input.marketingWhatsappOptIn !== undefined
        ? input.marketingWhatsappOptIn
        : current.marketingWhatsappOptIn
    const now = this.clock.now()

    const updated = await this.uow.run(async (tx) => {
      const saved = await this.accounts.updatePreferences(tx, {
        userId: session.userId,
        preferredLocale: nextLocale,
        marketingEmailOptIn: nextEmailOptIn,
        marketingWhatsappOptIn: nextWaOptIn,
        updatedAt: now,
      })

      if (nextEmailOptIn !== current.marketingEmailOptIn) {
        await this.accounts.recordConsent(tx, {
          id: this.ids.uuidv7(),
          userId: session.userId,
          purpose: 'marketing_email',
          granted: nextEmailOptIn,
          ipHash: input.ipHash ?? null,
          createdAt: now,
        })
      }

      if (nextWaOptIn !== current.marketingWhatsappOptIn) {
        await this.accounts.recordConsent(tx, {
          id: this.ids.uuidv7(),
          userId: session.userId,
          purpose: 'marketing_whatsapp',
          granted: nextWaOptIn,
          ipHash: input.ipHash ?? null,
          createdAt: now,
        })
      }

      return saved
    })

    return ok(updated)
  }

  public async listOrders(
    session: CustomerSession,
    limit = 50,
  ): Promise<ReadonlyArray<CustomerOrderSummary>> {
    return this.accounts.listOrdersForCustomer(session.userId, limit)
  }

  public async getOrderDetail(
    session: CustomerSession,
    orderIdOrNumber: string,
  ): Promise<Result<CustomerOrderDetail, DomainError>> {
    const order = await this.accounts.findOrderDetailForCustomer(session.userId, orderIdOrNumber)
    if (!order) {
      return err(domainError('NOT_FOUND', 'Commande introuvable.'))
    }
    return ok(order)
  }

  /**
   * « Recommander » en 1 tap (CA Phase 2) :
   * Ajoute au panier client les lignes disponibles aux PRIX ACTUELS du catalogue serveur
   * et renvoie un nouveau devis (quoteHash).
   */
  public async reorderOrder(
    session: CustomerSession,
    input: {
      readonly orderIdOrNumber: string
      readonly zoneId?: string | null
      readonly settings: PricingSettings
    },
  ): Promise<Result<ReorderOutcome, DomainError>> {
    const order = await this.accounts.findOrderDetailForCustomer(
      session.userId,
      input.orderIdOrNumber,
    )
    if (!order) {
      return err(domainError('NOT_FOUND', 'Commande introuvable.'))
    }

    const variantIds = order.items.map((i) => i.variantId)
    const [variants, availabilityMap] = await Promise.all([
      this.catalog.getSellableVariants(variantIds),
      this.inventory.getAvailability(variantIds),
    ])
    const variantsById = new Map(variants.map((v) => [v.variantId, v]))

    const skippedLines: ReorderSkippedLine[] = []
    let addedCount = 0
    let lastCartView: CartView = { cartId: null, quote: null, warnings: [] }

    for (const item of order.items) {
      const variant = variantsById.get(item.variantId)
      if (!variant || variant.productStatus !== 'active' || variant.variantStatus !== 'active') {
        skippedLines.push({
          variantId: item.variantId,
          productName: item.productName,
          formatLabel: item.formatLabel,
          reason: 'unavailable',
        })
        continue
      }

      const available = availabilityMap.get(item.variantId)?.available ?? 0
      if (available <= 0) {
        skippedLines.push({
          variantId: item.variantId,
          productName: item.productName,
          formatLabel: item.formatLabel,
          reason: 'out_of_stock',
        })
        continue
      }

      const qty = Math.min(item.quantity, input.settings.maxQtyPerLine, available)
      const setRes = await this.cartService.setItemQuantity({
        tokenHash: null,
        customerUserId: session.userId,
        locale: 'fr',
        variantId: item.variantId,
        quantity: qty,
        addedVia: 'ui',
        zoneId: input.zoneId ?? null,
        settings: input.settings,
      })

      if (setRes.ok) {
        lastCartView = setRes.value
        addedCount += 1
      }
    }

    if (addedCount === 0) {
      return err(
        domainError(
          'OUT_OF_STOCK',
          'Aucun article de cette commande n’est actuellement disponible en stock.',
          { skippedLines },
        ),
      )
    }

    const finalViewRes = await this.cartService.getCartView({
      tokenHash: null,
      customerUserId: session.userId,
      zoneId: input.zoneId ?? null,
      settings: input.settings,
    })

    return ok({
      cart: finalViewRes.ok ? finalViewRes.value : lastCartView,
      addedCount,
      skippedLines,
    })
  }

  public async listSavedRecipients(
    session: CustomerSession,
  ): Promise<ReadonlyArray<SavedRecipient>> {
    return this.accounts.listSavedRecipients(session.userId)
  }

  public async upsertSavedRecipient(
    session: CustomerSession,
    input: UpsertSavedRecipientInput,
  ): Promise<Result<SavedRecipient, DomainError>> {
    const label = input.label.trim()
    const recipientName = input.recipientName.trim()
    const neighborhood = input.neighborhood.trim()
    const landmark = input.landmark.trim()
    const commune = input.commune.trim()

    if (label.length < 2 || label.length > 60) {
      return err(
        domainError('VALIDATION_ERROR', 'Donnez un libellé court (ex. « Maman », « Tata Awa »).', {
          field: 'label',
        }),
      )
    }
    if (recipientName.length < 2 || recipientName.length > 120) {
      return err(
        domainError('VALIDATION_ERROR', 'Indiquez le nom complet du destinataire.', {
          field: 'recipientName',
        }),
      )
    }
    if (neighborhood.length < 2 || landmark.length < 2) {
      return err(
        domainError('VALIDATION_ERROR', 'Indiquez le quartier et un point de repère clair.'),
      )
    }

    const phoneRes = parseSenegalRecipientPhone(input.recipientPhone)
    if (!phoneRes.ok) return phoneRes

    const zone = await this.shipping.getZone(input.zoneId)
    const zoneCheck = validateZoneSelection(zone, commune)
    if (!zoneCheck.ok) return zoneCheck

    if (input.id) {
      const existing = await this.accounts.findSavedRecipient(session.userId, input.id)
      if (!existing) {
        return err(domainError('NOT_FOUND', 'Proche enregistré introuvable.'))
      }
    }

    const saved = await this.uow.run(async (tx) =>
      this.accounts.upsertSavedRecipient(tx, {
        id: input.id ?? this.ids.uuidv7(),
        userId: session.userId,
        label,
        recipientName,
        recipientPhoneE164: phoneRes.value.e164,
        zoneId: zoneCheck.value.zone.id,
        commune: zoneCheck.value.normalizedCommune,
        neighborhood,
        landmark,
        addressLine: input.addressLine?.trim() ? input.addressLine.trim().slice(0, 240) : null,
        instructions: input.instructions?.trim() ? input.instructions.trim().slice(0, 500) : null,
        isDefault: Boolean(input.isDefault),
        now: this.clock.now(),
      }),
    )

    return ok(saved)
  }

  public async deleteSavedRecipient(
    session: CustomerSession,
    recipientId: string,
  ): Promise<Result<void, DomainError>> {
    const deleted = await this.accounts.deleteSavedRecipient(session.userId, recipientId)
    if (!deleted) {
      return err(domainError('NOT_FOUND', 'Proche enregistré introuvable.'))
    }
    return ok(undefined)
  }

  public async exportPersonalData(
    session: CustomerSession,
  ): Promise<Result<CustomerDataExport, DomainError>> {
    const exported = await this.accounts.exportCustomerData({
      userId: session.userId,
      name: session.name,
      phoneE164: session.phoneE164,
      email: session.email,
      exportedAt: this.clock.now(),
    })
    return ok(exported)
  }

  public async deleteAndAnonymizeAccount(
    session: CustomerSession,
    input: {
      readonly password: string
      readonly confirmation: string
      readonly requestHeaders: Headers
    },
  ): Promise<Result<AuthSignOutOutcome, DomainError>> {
    if (input.confirmation.trim().toUpperCase() !== 'SUPPRIMER') {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Veuillez saisir SUPPRIMER pour confirmer la suppression de votre compte.',
          { field: 'confirmation' },
        ),
      )
    }

    const passwordValid = await this.auth.verifyPassword({
      phoneE164: session.phoneE164,
      password: input.password,
    })
    if (!passwordValid) {
      return err(
        domainError('UNAUTHORIZED', 'Mot de passe incorrect. Suppression annulée.', {
          field: 'password',
        }),
      )
    }

    const now = this.clock.now()
    await this.uow.run(async (tx) => {
      await this.accounts.anonymizeCustomerCommerceData(tx, {
        userId: session.userId,
        anonymizedAt: now,
      })
    })

    const signOutRes = await this.auth.logout(input.requestHeaders)
    await this.auth.deleteAuthUser(session.userId)

    return ok({
      setCookieHeaders: signOutRes.ok ? signOutRes.value.setCookieHeaders : [],
    })
  }
}
