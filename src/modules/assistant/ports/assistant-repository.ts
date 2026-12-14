import type { Locale } from '@/modules/shared'
import type { AssistantIntent, ValidatorResultStatus } from '../domain/assistant-types'

export interface ChatSessionRecord {
  readonly id: string
  readonly customerUserId: string | null
  readonly cartId: string | null
  readonly locale: Locale
  readonly ipHash: string
  readonly turnstileVerifiedAt: Date
  readonly messageCount: number
  readonly tokensIn: number
  readonly tokensOut: number
  readonly flagged: boolean
  readonly flaggedReason: string | null
  readonly createdAt: Date
  readonly lastActivityAt: Date
}

export interface ChatMessageRecord {
  readonly id: string
  readonly sessionId: string
  readonly role: 'user' | 'assistant' | 'tool'
  readonly contentRedacted: string
  readonly intent: AssistantIntent | null
  readonly toolCalls: ReadonlyArray<Record<string, unknown>> | null
  readonly validatorResult: ValidatorResultStatus | null
  readonly latencyMs: number | null
  readonly tokensIn: number | null
  readonly tokensOut: number | null
  readonly createdAt: Date
}

export interface DailyUsageRecord {
  readonly day: string
  readonly tokensIn: number
  readonly tokensOut: number
  readonly requests: number
  readonly fallbacks: number
}

export interface AssistantRepository {
  createSession(input: {
    readonly id: string
    readonly customerUserId: string | null
    readonly cartId: string | null
    readonly locale: Locale
    readonly ipHash: string
    readonly now: Date
  }): Promise<ChatSessionRecord>

  findSessionById(sessionId: string): Promise<ChatSessionRecord | null>

  listRecentMessages(sessionId: string, limit: number): Promise<ReadonlyArray<ChatMessageRecord>>

  countSessionAbuseMessages(sessionId: string): Promise<number>

  recordTurn(input: {
    readonly sessionId: string
    readonly userMessageId: string
    readonly assistantMessageId: string
    readonly userContentRedacted: string
    readonly assistantContentRedacted: string
    readonly intent: AssistantIntent
    readonly toolCalls: ReadonlyArray<Record<string, unknown>>
    readonly validatorResult: ValidatorResultStatus
    readonly latencyMs: number
    readonly tokensIn: number
    readonly tokensOut: number
    readonly flagSessionReason?: string | null
    readonly now: Date
  }): Promise<void>

  getDailyUsage(dayIso: string): Promise<DailyUsageRecord>

  recordDailyUsage(input: {
    readonly dayIso: string
    readonly tokensIn: number
    readonly tokensOut: number
    readonly requestsDelta: number
    readonly fallbacksDelta: number
  }): Promise<void>

  purgeSessionsOlderThan(cutoff: Date): Promise<number>
}
