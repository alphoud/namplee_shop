import type { NotificationChannel, NotificationMessage } from '@/modules/notifications'

export class ResendNotificationChannel implements NotificationChannel {
  public readonly channel = 'email' as const
  public readonly providerName = 'resend'

  constructor(
    private readonly apiKey: string,
    private readonly fromAddress: string,
  ) {}

  public async send(message: NotificationMessage): Promise<{ readonly providerMessageId?: string }> {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.fromAddress,
        to: [message.to],
        subject: message.subject ?? "Namp'lee",
        text: message.body,
      }),
    })

    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`Échec envoi Resend (HTTP ${response.status}) : ${detail.slice(0, 200)}`)
    }

    const payload = (await response.json()) as { id?: string }
    return { providerMessageId: payload.id }
  }
}
