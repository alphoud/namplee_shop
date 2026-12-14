import type { BotVerifier } from '@/modules/shared'

const CLOUDFLARE_DUMMY_SECRET = '1x0000000000000000000000000000000AA'

export class TurnstileBotVerifier implements BotVerifier {
  constructor(
    private readonly secretKey: string | undefined,
    private readonly appEnv: 'local' | 'staging' | 'production',
  ) {}

  public async verify(token: string, ip: string): Promise<boolean> {
    if (!token.trim()) {
      return false
    }

    if (this.appEnv === 'local' && (!this.secretKey || this.secretKey === CLOUDFLARE_DUMMY_SECRET)) {
      return token !== 'FORCE_FAIL'
    }

    if (!this.secretKey) {
      return false
    }

    const body = new URLSearchParams({
      secret: this.secretKey,
      response: token,
      remoteip: ip,
    })

    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    })

    if (!response.ok) {
      return false
    }

    const payload = (await response.json()) as { success?: boolean }
    return payload.success === true
  }
}
