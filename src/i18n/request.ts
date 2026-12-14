import { cookies } from 'next/headers'
import { getRequestConfig } from 'next-intl/server'
import frMessages from './fr.json'
import woMessages from './wo.json'

type MessageObject = Record<string, unknown>

function deepMerge(base: MessageObject, override: MessageObject): MessageObject {
  const result: MessageObject = { ...base }
  for (const [key, val] of Object.entries(override)) {
    if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      typeof result[key] === 'object' &&
      result[key] !== null
    ) {
      result[key] = deepMerge(result[key] as MessageObject, val as MessageObject)
    } else if (val !== undefined) {
      result[key] = val
    }
  }
  return result
}

export default getRequestConfig(async ({ requestLocale }) => {
  const wolofEnabled = process.env.WOLOF_ENABLED === 'true'
  const requested = await requestLocale

  let cookieLocale: string | undefined
  if (wolofEnabled) {
    try {
      const store = await cookies()
      cookieLocale = store.get('namplee_locale')?.value
    } catch {
      // Contexte statique sans cookies
    }
  }

  const preferred = cookieLocale ?? requested
  const locale = wolofEnabled && preferred === 'wo' ? 'wo' : 'fr'

  const messages =
    locale === 'wo'
      ? deepMerge(frMessages as MessageObject, woMessages as MessageObject)
      : frMessages

  return {
    locale,
    messages,
    timeZone: 'Africa/Dakar',
  }
})
