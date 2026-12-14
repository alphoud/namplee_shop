import nodemailer, { type Transporter } from 'nodemailer'
import type { NotificationChannel, NotificationMessage } from '@/modules/notifications'

export class SmtpNotificationChannel implements NotificationChannel {
  public readonly channel = 'email' as const
  public readonly providerName = 'smtp'
  private readonly transporter: Transporter

  constructor(
    smtpUrl: string,
    private readonly fromAddress: string,
  ) {
    this.transporter = nodemailer.createTransport(smtpUrl)
  }

  public async send(message: NotificationMessage): Promise<{ readonly providerMessageId?: string }> {
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: message.to,
      subject: message.subject ?? "Namp'lee",
      text: message.body,
    })

    return { providerMessageId: info.messageId }
  }
}
