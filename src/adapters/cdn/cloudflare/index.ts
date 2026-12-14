import type { CdnPurger } from '@/modules/shared'

export class NoopCdnPurger implements CdnPurger {
  public async purgeUrls(_urls: string[]): Promise<void> {
    // Intentionnellement sans effet en développement local (CDN_PURGER=none)
  }
}

export class CloudflareCdnPurger implements CdnPurger {
  constructor(
    private readonly zoneId: string,
    private readonly apiToken: string,
  ) {}

  public async purgeUrls(urls: string[]): Promise<void> {
    if (urls.length === 0) return

    const response = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${this.zoneId}/purge_cache`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ files: urls }),
      },
    )

    if (!response.ok) {
      throw new Error(`Échec purge Cloudflare CDN (HTTP ${response.status})`)
    }
  }
}
