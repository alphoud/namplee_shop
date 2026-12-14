import { and, desc, eq, lt, sql } from 'drizzle-orm'
import type {
  AssistantIntent,
  AssistantRepository,
  ChatMessageRecord,
  ChatSessionRecord,
  DailyUsageRecord,
  ValidatorResultStatus,
} from '@/modules/assistant'
import type { Locale } from '@/modules/shared'
import type { CommerceDb } from '../client'
import { assistantUsageDaily, chatMessages, chatSessions } from '../schema'

function toSessionRecord(row: typeof chatSessions.$inferSelect): ChatSessionRecord {
  return {
    id: row.id,
    customerUserId: row.customerUserId,
    cartId: row.cartId,
    locale: row.locale as Locale,
    ipHash: row.ipHash,
    turnstileVerifiedAt: row.turnstileVerifiedAt,
    messageCount: row.messageCount,
    tokensIn: row.tokensIn,
    tokensOut: row.tokensOut,
    flagged: row.flagged,
    flaggedReason: row.flaggedReason,
    createdAt: row.createdAt,
    lastActivityAt: row.lastActivityAt,
  }
}

export class DrizzleAssistantRepository implements AssistantRepository {
  constructor(private readonly db: CommerceDb) {}

  public async createSession(input: {
    readonly id: string
    readonly customerUserId: string | null
    readonly cartId: string | null
    readonly locale: Locale
    readonly ipHash: string
    readonly now: Date
  }): Promise<ChatSessionRecord> {
    const [inserted] = await this.db
      .insert(chatSessions)
      .values({
        id: input.id,
        customerUserId: input.customerUserId,
        cartId: input.cartId,
        locale: input.locale,
        ipHash: input.ipHash,
        turnstileVerifiedAt: input.now,
        messageCount: 0,
        tokensIn: 0,
        tokensOut: 0,
        flagged: false,
        createdAt: input.now,
        lastActivityAt: input.now,
      })
      .returning()

    return toSessionRecord(inserted!)
  }

  public async findSessionById(sessionId: string): Promise<ChatSessionRecord | null> {
    const [row] = await this.db
      .select()
      .from(chatSessions)
      .where(eq(chatSessions.id, sessionId))
      .limit(1)
    return row ? toSessionRecord(row) : null
  }

  public async listRecentMessages(
    sessionId: string,
    limit: number,
  ): Promise<ReadonlyArray<ChatMessageRecord>> {
    const rows = await this.db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.sessionId, sessionId))
      .orderBy(desc(chatMessages.createdAt))
      .limit(limit * 2)

    return rows.reverse().map((r) => ({
      id: r.id,
      sessionId: r.sessionId,
      role: r.role as ChatMessageRecord['role'],
      contentRedacted: r.contentRedacted,
      intent: (r.intent as AssistantIntent | null) ?? null,
      toolCalls: r.toolCalls ?? null,
      validatorResult: (r.validatorResult as ValidatorResultStatus | null) ?? null,
      latencyMs: r.latencyMs,
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      createdAt: r.createdAt,
    }))
  }

  public async countSessionAbuseMessages(sessionId: string): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.sessionId, sessionId),
          eq(chatMessages.role, 'assistant'),
          eq(chatMessages.intent, 'abuse'),
        ),
      )
    return row?.count ?? 0
  }

  public async recordTurn(input: {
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
  }): Promise<void> {
    const assistantTime = new Date(input.now.getTime() + 1)

    await this.db.transaction(async (tx) => {
      await tx.insert(chatMessages).values([
        {
          id: input.userMessageId,
          sessionId: input.sessionId,
          role: 'user',
          contentRedacted: input.userContentRedacted,
          intent: input.intent,
          createdAt: input.now,
        },
        {
          id: input.assistantMessageId,
          sessionId: input.sessionId,
          role: 'assistant',
          contentRedacted: input.assistantContentRedacted,
          intent: input.intent,
          toolCalls: input.toolCalls.length > 0 ? [...input.toolCalls] : null,
          validatorResult: input.validatorResult,
          latencyMs: input.latencyMs,
          tokensIn: input.tokensIn,
          tokensOut: input.tokensOut,
          createdAt: assistantTime,
        },
      ])

      await tx
        .update(chatSessions)
        .set({
          messageCount: sql`${chatSessions.messageCount} + 1`,
          tokensIn: sql`${chatSessions.tokensIn} + ${input.tokensIn}`,
          tokensOut: sql`${chatSessions.tokensOut} + ${input.tokensOut}`,
          lastActivityAt: assistantTime,
          ...(input.flagSessionReason
            ? { flagged: true, flaggedReason: input.flagSessionReason }
            : {}),
        })
        .where(eq(chatSessions.id, input.sessionId))
    })
  }

  public async getDailyUsage(dayIso: string): Promise<DailyUsageRecord> {
    const [row] = await this.db
      .select()
      .from(assistantUsageDaily)
      .where(eq(assistantUsageDaily.day, dayIso))
      .limit(1)

    if (!row) {
      return {
        day: dayIso,
        tokensIn: 0,
        tokensOut: 0,
        requests: 0,
        fallbacks: 0,
      }
    }

    return {
      day: row.day,
      tokensIn: row.tokensIn,
      tokensOut: row.tokensOut,
      requests: row.requests,
      fallbacks: row.fallbacks,
    }
  }

  public async recordDailyUsage(input: {
    readonly dayIso: string
    readonly tokensIn: number
    readonly tokensOut: number
    readonly requestsDelta: number
    readonly fallbacksDelta: number
  }): Promise<void> {
    await this.db
      .insert(assistantUsageDaily)
      .values({
        day: input.dayIso,
        tokensIn: input.tokensIn,
        tokensOut: input.tokensOut,
        requests: input.requestsDelta,
        fallbacks: input.fallbacksDelta,
      })
      .onConflictDoUpdate({
        target: assistantUsageDaily.day,
        set: {
          tokensIn: sql`${assistantUsageDaily.tokensIn} + ${input.tokensIn}`,
          tokensOut: sql`${assistantUsageDaily.tokensOut} + ${input.tokensOut}`,
          requests: sql`${assistantUsageDaily.requests} + ${input.requestsDelta}`,
          fallbacks: sql`${assistantUsageDaily.fallbacks} + ${input.fallbacksDelta}`,
        },
      })
  }

  public async purgeSessionsOlderThan(cutoff: Date): Promise<number> {
    const deleted = await this.db
      .delete(chatSessions)
      .where(lt(chatSessions.lastActivityAt, cutoff))
      .returning({ id: chatSessions.id })
    return deleted.length
  }
}
