export type { NotificationMessage, NotificationChannel } from './ports/notification-channel'
export type {
  ClaimedOutboxEvent,
  WaitingBackInStockSubscriber,
  OutboxRepository,
} from './ports/outbox-repository'
export {
  DEFAULT_TEMPLATES_FR,
  DEFAULT_TEMPLATES_WO,
  getDefaultTemplate,
  renderMessageTemplate,
} from './domain/template-renderer'
export {
  OUTBOX_BACKOFF_SECONDS,
  OUTBOX_MAX_ATTEMPTS,
  OutboxProcessor,
  type OutboxProcessorConfig,
  type OutboxBatchSummary,
} from './application/outbox-processor'
