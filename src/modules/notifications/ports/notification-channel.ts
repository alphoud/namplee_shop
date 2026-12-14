import type { Locale } from '@/modules/shared'

export interface NotificationMessage {
  readonly templateKey: string
  readonly locale: Locale
  readonly to: string
  readonly subject?: string
  readonly body: string
  readonly variables: Readonly<Record<string, string>>
}

export interface NotificationChannel {
  readonly channel: 'email' | 'whatsapp' | 'sms'
  readonly providerName: string
  send(message: NotificationMessage): Promise<{ readonly providerMessageId?: string }>
}
