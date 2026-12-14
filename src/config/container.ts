import { getPayload, type Payload } from 'payload'
import { BetterAuthCustomerAdapter } from '@/adapters/auth/better-auth'
import { TurnstileBotVerifier } from '@/adapters/bot/turnstile'
import { CloudflareCdnPurger, NoopCdnPurger } from '@/adapters/cdn/cloudflare'
import { PayloadAssistantKnowledgeReader } from '@/adapters/cms/payload/assistant-knowledge-reader'
import { PayloadCatalogReader } from '@/adapters/cms/payload/catalog-reader'
import { PayloadShippingConfigReader } from '@/adapters/cms/payload/shipping-config-reader'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import { DrizzleAccountRepository } from '@/adapters/db/drizzle/repositories/account-repository'
import { DrizzleAssistantRepository } from '@/adapters/db/drizzle/repositories/assistant-repository'
import { DrizzleCartRepository } from '@/adapters/db/drizzle/repositories/cart-repository'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import { DrizzleOrderRepository } from '@/adapters/db/drizzle/repositories/order-repository'
import { DrizzleOutboxRepository } from '@/adapters/db/drizzle/repositories/outbox-repository'
import { DrizzlePaymentRepository } from '@/adapters/db/drizzle/repositories/payment-repository'
import { DrizzlePromotionRepository } from '@/adapters/db/drizzle/repositories/promotion-repository'
import { DrizzleReviewRepository } from '@/adapters/db/drizzle/repositories/review-repository'
import { DrizzleUnitOfWork } from '@/adapters/db/drizzle/unit-of-work'
import { ManualDeliveryProvider } from '@/adapters/delivery/manual'
import { YangoApiDeliveryProvider } from '@/adapters/delivery/yango'
import { DeterministicLocalAssistantLlmAdapter } from '@/adapters/llm/deterministic'
import { GeminiAssistantLlmAdapter } from '@/adapters/llm/gemini'
import { ConsoleNotificationChannel } from '@/adapters/notifications/console'
import { ResendNotificationChannel } from '@/adapters/notifications/email-resend'
import { SmtpNotificationChannel } from '@/adapters/notifications/email-smtp'
import { WhatsAppCloudNotificationChannel } from '@/adapters/notifications/whatsapp-cloud'
import { ManualPaymentProvider } from '@/adapters/payments/manual'
import { PaydunyaPaymentProvider } from '@/adapters/payments/paydunya'
import { WavePaymentProvider } from '@/adapters/payments/wave'
import { MemoryRateLimiter } from '@/adapters/ratelimit/memory'
import { PostgresRateLimiter } from '@/adapters/ratelimit/postgres'
import { S3MediaStorage } from '@/adapters/storage/s3'
import {
  CustomerAccountService,
  type AccountRepository,
  type CustomerAuthPort,
} from '@/modules/accounts'
import {
  AssistantService,
  AssistantToolsRunner,
  type AssistantKnowledgeReader,
  type AssistantLlmPort,
  type AssistantRepository,
} from '@/modules/assistant'
import { CartService, type CartRepository } from '@/modules/cart'
import type { CatalogReader } from '@/modules/catalog'
import type { DeliveryProvider, ShippingConfigReader } from '@/modules/fulfillment'
import { InventoryService, type InventoryRepository } from '@/modules/inventory'
import { CommercialDocumentService } from '@/modules/legal'
import { OutboxProcessor, type NotificationChannel, type OutboxRepository } from '@/modules/notifications'
import {
  OrderConfirmationService,
  OrderOperationsService,
  PlaceOrderService,
  type OrderRepository,
} from '@/modules/orders'
import {
  OnlinePaymentService,
  type PaymentProvider,
  type PaymentRepository,
} from '@/modules/payments'
import { PromotionService, type PromotionRepository } from '@/modules/promotions'
import { ReviewService, type ReviewRepository } from '@/modules/reviews'
import {
  DefaultIdGenerator,
  SystemClock,
  type BotVerifier,
  type CdnPurger,
  type Clock,
  type IdGenerator,
  type MediaStorage,
  type RateLimiter,
  type UnitOfWork,
} from '@/modules/shared'
import { getEnv, type AppEnvConfig } from './env'

export interface AppContainer {
  readonly env: AppEnvConfig
  readonly clock: Clock
  readonly ids: IdGenerator
  readonly uow: UnitOfWork
  readonly inventoryRepository: InventoryRepository
  readonly inventoryService: InventoryService
  readonly catalogReader: CatalogReader
  readonly shippingConfigReader: ShippingConfigReader
  readonly cartRepository: CartRepository
  readonly cartService: CartService
  readonly customerAuth: CustomerAuthPort
  readonly accountRepository: AccountRepository
  readonly customerAccountService: CustomerAccountService
  readonly assistantKnowledgeReader: AssistantKnowledgeReader
  readonly assistantRepository: AssistantRepository
  readonly assistantLlm: AssistantLlmPort
  readonly assistantService: AssistantService
  readonly orderRepository: OrderRepository
  readonly commercialDocumentService: CommercialDocumentService
  readonly placeOrderService: PlaceOrderService
  readonly orderConfirmationService: OrderConfirmationService
  readonly orderOperationsService: OrderOperationsService
  readonly outboxRepository: OutboxRepository
  readonly outboxProcessor: OutboxProcessor
  readonly mediaStorage: MediaStorage
  readonly rateLimiter: RateLimiter
  readonly botVerifier: BotVerifier
  readonly cdnPurger: CdnPurger
  readonly emailChannel: NotificationChannel
  readonly whatsappChannel: NotificationChannel | null
  readonly paymentProviders: ReadonlyMap<string, PaymentProvider>
  readonly paymentRepository: PaymentRepository
  readonly onlinePaymentService: OnlinePaymentService
  readonly promotionRepository: PromotionRepository
  readonly promotionService: PromotionService
  readonly reviewRepository: ReviewRepository
  readonly reviewService: ReviewService
  readonly deliveryProviders: ReadonlyMap<string, DeliveryProvider>
  readonly getPayloadClient: () => Promise<Payload>
}

let cachedContainer: AppContainer | null = null

async function loadPayloadClient(): Promise<Payload> {
  const { default: config } = await import('@payload-config')
  return getPayload({ config })
}

export function createContainer(env: AppEnvConfig = getEnv()): AppContainer {
  const clock: Clock = new SystemClock()
  const ids: IdGenerator = new DefaultIdGenerator()
  const db = getCommerceDb()
  const uow: UnitOfWork = new DrizzleUnitOfWork(db)

  const inventoryRepository: InventoryRepository = new DrizzleInventoryRepository(db)
  const inventoryService = new InventoryService(uow, inventoryRepository)
  const catalogReader: CatalogReader = new PayloadCatalogReader(
    loadPayloadClient,
    inventoryRepository,
  )
  const shippingConfigReader: ShippingConfigReader = new PayloadShippingConfigReader(
    loadPayloadClient,
  )
  const promotionRepository: PromotionRepository = new DrizzlePromotionRepository(db)
  const promotionService = new PromotionService(promotionRepository, clock, ids)

  const cartRepository: CartRepository = new DrizzleCartRepository(db)
  const cartService = new CartService(
    cartRepository,
    catalogReader,
    inventoryRepository,
    shippingConfigReader,
    clock,
    ids,
    promotionRepository,
  )

  const rateLimiter: RateLimiter =
    env.RATE_LIMITER === 'postgres' ? new PostgresRateLimiter(db) : new MemoryRateLimiter(clock)

  const customerAuth: CustomerAuthPort = new BetterAuthCustomerAdapter(db, env)
  const accountRepository: AccountRepository = new DrizzleAccountRepository(db)
  const customerAccountService = new CustomerAccountService(
    customerAuth,
    accountRepository,
    cartService,
    catalogReader,
    inventoryRepository,
    shippingConfigReader,
    uow,
    rateLimiter,
    clock,
    ids,
  )

  const botVerifier: BotVerifier = new TurnstileBotVerifier(env.TURNSTILE_SECRET_KEY, env.APP_ENV)

  const emailChannel: NotificationChannel =
    env.EMAIL_PROVIDER === 'resend' && env.RESEND_API_KEY
      ? new ResendNotificationChannel(env.RESEND_API_KEY, env.EMAIL_FROM)
      : env.EMAIL_PROVIDER === 'smtp' && env.SMTP_URL
        ? new SmtpNotificationChannel(env.SMTP_URL, env.EMAIL_FROM)
        : new ConsoleNotificationChannel('email')

  const drizzleOrderRepo = new DrizzleOrderRepository(db)
  const orderRepository: OrderRepository = drizzleOrderRepo
  const commercialDocumentService = new CommercialDocumentService(
    drizzleOrderRepo,
    () => ids.uuidv7(),
    () => clock.now(),
  )
  const placeOrderService = new PlaceOrderService(
    uow,
    orderRepository,
    inventoryRepository,
    catalogReader,
    shippingConfigReader,
    botVerifier,
    rateLimiter,
    clock,
    ids,
    promotionRepository,
  )
  const orderConfirmationService = new OrderConfirmationService(
    uow,
    orderRepository,
    inventoryRepository,
    clock,
  )
  const orderOperationsService = new OrderOperationsService(
    uow,
    orderRepository,
    inventoryRepository,
    commercialDocumentService,
    clock,
    promotionRepository,
  )

  const reviewRepository: ReviewRepository = new DrizzleReviewRepository(db)
  const reviewService = new ReviewService(
    reviewRepository,
    orderRepository,
    catalogReader,
    clock,
    ids,
  )

  const whatsappChannel: NotificationChannel | null =
    env.WHATSAPP_PROVIDER === 'cloud_api' &&
    env.WHATSAPP_CLOUD_TOKEN &&
    env.WHATSAPP_PHONE_NUMBER_ID
      ? new WhatsAppCloudNotificationChannel(
          env.WHATSAPP_CLOUD_TOKEN,
          env.WHATSAPP_PHONE_NUMBER_ID,
        )
      : null

  const outboxRepository: OutboxRepository = new DrizzleOutboxRepository(db)
  const outboxProcessor = new OutboxProcessor(
    outboxRepository,
    emailChannel,
    clock,
    {
      shopWhatsappDisplay: '+221 76 021 00 00',
      appBaseUrl: env.APP_BASE_URL,
    },
    whatsappChannel,
  )

  const assistantKnowledgeReader: AssistantKnowledgeReader = new PayloadAssistantKnowledgeReader(
    loadPayloadClient,
  )
  const assistantRepository: AssistantRepository = new DrizzleAssistantRepository(db)
  const assistantLlm: AssistantLlmPort = env.GEMINI_API_KEY
    ? new GeminiAssistantLlmAdapter(env.GEMINI_API_KEY, env.LLM_MODEL)
    : new DeterministicLocalAssistantLlmAdapter()
  const assistantToolsRunner = new AssistantToolsRunner(
    assistantKnowledgeReader,
    inventoryRepository,
    shippingConfigReader,
    cartService,
    orderRepository,
    rateLimiter,
    ids,
  )
  const assistantService = new AssistantService(
    assistantKnowledgeReader,
    assistantRepository,
    assistantLlm,
    assistantToolsRunner,
    botVerifier,
    rateLimiter,
    clock,
    ids,
  )

  const mediaStorage: MediaStorage = new S3MediaStorage({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    publicBaseUrl: env.MEDIA_PUBLIC_BASE_URL,
  })

  const cdnPurger: CdnPurger =
    env.CDN_PURGER === 'cloudflare' && env.CLOUDFLARE_ZONE_ID && env.CLOUDFLARE_API_TOKEN
      ? new CloudflareCdnPurger(env.CLOUDFLARE_ZONE_ID, env.CLOUDFLARE_API_TOKEN)
      : new NoopCdnPurger()

  const paymentProviders = new Map<string, PaymentProvider>()
  if (env.PAYMENT_PROVIDERS.includes('manual')) {
    paymentProviders.set('manual', new ManualPaymentProvider())
  }
  if (env.PAYMENT_PROVIDERS.includes('wave') && env.WAVE_API_KEY && env.WAVE_WEBHOOK_SECRET) {
    paymentProviders.set('wave', new WavePaymentProvider(env.WAVE_API_KEY, env.WAVE_WEBHOOK_SECRET))
  }
  if (
    env.PAYMENT_PROVIDERS.includes('paydunya') &&
    env.PAYDUNYA_MASTER_KEY &&
    env.PAYDUNYA_PRIVATE_KEY &&
    env.PAYDUNYA_TOKEN
  ) {
    paymentProviders.set(
      'paydunya',
      new PaydunyaPaymentProvider({
        masterKey: env.PAYDUNYA_MASTER_KEY,
        privateKey: env.PAYDUNYA_PRIVATE_KEY,
        token: env.PAYDUNYA_TOKEN,
        callbackUrl: `${env.APP_BASE_URL.replace(/\/+$/, '')}/api/webhooks/payments/paydunya`,
      }),
    )
  }

  const paymentRepository: PaymentRepository = new DrizzlePaymentRepository(db)
  const onlinePaymentService = new OnlinePaymentService(
    paymentProviders,
    paymentRepository,
    uow,
    clock,
    ids,
  )

  const deliveryProviders = new Map<string, DeliveryProvider>()
  if (env.DELIVERY_PROVIDERS.includes('manual')) {
    deliveryProviders.set('manual', new ManualDeliveryProvider('manual'))
  }
  if (env.DELIVERY_PROVIDERS.includes('yango')) {
    deliveryProviders.set(
      'yango',
      env.YANGO_API_KEY
        ? new YangoApiDeliveryProvider(env.YANGO_API_KEY)
        : new ManualDeliveryProvider('yango'),
    )
  }

  return {
    env,
    clock,
    ids,
    uow,
    inventoryRepository,
    inventoryService,
    catalogReader,
    shippingConfigReader,
    cartRepository,
    cartService,
    customerAuth,
    accountRepository,
    customerAccountService,
    assistantKnowledgeReader,
    assistantRepository,
    assistantLlm,
    assistantService,
    orderRepository,
    commercialDocumentService,
    placeOrderService,
    orderConfirmationService,
    orderOperationsService,
    outboxRepository,
    outboxProcessor,
    mediaStorage,
    rateLimiter,
    botVerifier,
    cdnPurger,
    emailChannel,
    whatsappChannel,
    paymentProviders,
    paymentRepository,
    onlinePaymentService,
    promotionRepository,
    promotionService,
    reviewRepository,
    reviewService,
    deliveryProviders,
    getPayloadClient: loadPayloadClient,
  }
}

export function getContainer(): AppContainer {
  if (!cachedContainer) {
    cachedContainer = createContainer()
  }
  return cachedContainer
}

export function resetContainer(): void {
  cachedContainer = null
}
