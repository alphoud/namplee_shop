/**
 * Rédaction PII avant persistance dans commerce.chat_messages.content_redacted (§11.1, §13.3).
 */
export function redactChatContent(raw: string): string {
  return raw
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]')
    .replace(/(?<!\w)(?:\+|00)?\d(?:[\s.-]?\d){7,14}\b/g, '[TEL]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[JETON]')
}
