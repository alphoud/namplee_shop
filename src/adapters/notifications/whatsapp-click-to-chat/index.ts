import { DEFAULT_TEMPLATES_FR, renderMessageTemplate } from '@/modules/notifications'

export function buildClickToChatUrl(
  targetPhoneE164: string,
  templateKey: keyof typeof DEFAULT_TEMPLATES_FR,
  variables: Readonly<Record<string, string>>,
): string {
  const digits = targetPhoneE164.replace(/\D/g, '')
  const template = DEFAULT_TEMPLATES_FR[templateKey]
  const text = template ? renderMessageTemplate(template.body, variables) : ''
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}
