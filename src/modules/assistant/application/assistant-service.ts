import {
  domainError,
  err,
  ok,
  type BotVerifier,
  type Clock,
  type DomainError,
  type IdGenerator,
  type Locale,
  type RateLimiter,
  type Result,
} from '@/modules/shared'
import {
  createTurnTokenRegistry,
  type AssistantIntent,
  type AssistantStructuredOutput,
  type AssistantTurnResponse,
  type TurnTokenRegistry,
  type ValidatorResultStatus,
} from '../domain/assistant-types'
import {
  ABUSE_REFUSAL_MESSAGE,
  AI_TRANSPARENCY_DISCLOSURE,
  ASSISTANT_DISABLED_MESSAGE,
  BUDGET_EXCEEDED_MESSAGE,
  detectMedicalQuery,
  detectPromptInjectionOrAbuse,
  MEDICAL_REFUSAL_MESSAGE,
  OUT_OF_SCOPE_MESSAGE,
  SESSION_FLAGGED_MESSAGE,
} from '../domain/guardrails'
import {
  parseAssistantJson,
  renderValidatedMessage,
  validateAssistantOutput,
} from '../domain/output-validator'
import { redactChatContent } from '../domain/pii-redactor'
import type { AssistantKnowledgeReader } from '../ports/assistant-knowledge-reader'
import type { AssistantLlmPort } from '../ports/assistant-llm-port'
import type { AssistantRepository, ChatSessionRecord } from '../ports/assistant-repository'
import { ARAME_SYSTEM_PROMPT_V1 } from '../prompts/system.v1'
import { ASSISTANT_TOOL_DEFINITIONS, type AssistantToolsRunner } from './assistant-tools'

const MAX_MESSAGE_LENGTH = 500
const MAX_TURNS_PER_SESSION = 30
const SESSION_RATE_LIMIT_MAX = 10
const SESSION_RATE_LIMIT_WINDOW_SEC = 60
const IP_DAILY_LIMIT_MAX = 100
const IP_DAILY_LIMIT_WINDOW_SEC = 24 * 60 * 60
const MAX_ABUSE_BEFORE_FLAG = 3
const SESSION_RETENTION_DAYS = 30

function buildSafeFallbackMessage(intent: AssistantIntent, registry: TurnTokenRegistry): string {
  switch (intent) {
    case 'medical':
      return MEDICAL_REFUSAL_MESSAGE
    case 'abuse':
      return ABUSE_REFUSAL_MESSAGE
    case 'out_of_scope':
      return OUT_OF_SCOPE_MESSAGE
    case 'delivery_question':
      return "Nous livrons à Dakar et ses environs jusqu'à Thiès. Sélectionnez votre commune au panier pour voir les frais et délais exacts, ou écrivez-nous sur WhatsApp."
    case 'add_to_cart':
      if (registry.proposals.size > 0) {
        return 'Voici votre proposition prête à ajouter au panier en un clic ci-dessous.'
      }
      return 'Découvrez nos chantillys ci-dessous et choisissez le format souhaité pour l’ajouter à votre panier.'
    case 'product_question':
    case 'recommendation':
      if (registry.productCards.size > 0) {
        return 'Voici les soins Namp’lee correspondants, avec les prix et disponibilités en direct de notre boutique.'
      }
      return 'Découvrez nos chantillys de karité fouettées à la main dans la boutique ou écrivez-nous sur WhatsApp.'
    default:
      return "Amul solo — je vous invite à consulter nos fiches produits ou à contacter directement notre équipe sur WhatsApp."
  }
}

function extractOrderNumbersFromText(text: string): string[] {
  const matches = text.match(/\b[A-Z]{2,5}-\d{4}-\d{4,8}\b/gi)
  return matches ? Array.from(new Set(matches.map((m) => m.toUpperCase()))) : []
}

function buildWhatsAppDirectUrl(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '')
  return `https://wa.me/${digits}?text=${encodeURIComponent("Bonjour Namp'lee, j'ai une question sur vos soins.")}`
}

export class AssistantService {
  constructor(
    private readonly knowledge: AssistantKnowledgeReader,
    private readonly repository: AssistantRepository,
    private readonly llm: AssistantLlmPort,
    private readonly toolsRunner: AssistantToolsRunner,
    private readonly botVerifier: BotVerifier,
    private readonly rateLimiter: RateLimiter,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  public async getConfigAndSession(sessionId: string | null) {
    const config = await this.knowledge.getAssistantConfig()
    if (!sessionId) {
      return {
        enabled: config.enabled,
        personaName: config.personaName,
        disclosure: AI_TRANSPARENCY_DISCLOSURE,
        whatsappUrl: buildWhatsAppDirectUrl(config.primaryWhatsappE164),
        sessionId: null,
        messages: [],
      }
    }

    const session = await this.repository.findSessionById(sessionId)
    if (!session) {
      return {
        enabled: config.enabled,
        personaName: config.personaName,
        disclosure: AI_TRANSPARENCY_DISCLOSURE,
        whatsappUrl: buildWhatsAppDirectUrl(config.primaryWhatsappE164),
        sessionId: null,
        messages: [],
      }
    }

    const recent = await this.repository.listRecentMessages(session.id, 10)
    return {
      enabled: config.enabled,
      personaName: config.personaName,
      disclosure: AI_TRANSPARENCY_DISCLOSURE,
      whatsappUrl: buildWhatsAppDirectUrl(config.primaryWhatsappE164),
      sessionId: session.id,
      flagged: session.flagged,
      messages: recent
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({
          id: m.id,
          role: m.role,
          content: m.contentRedacted,
          intent: m.intent,
          createdAt: m.createdAt.toISOString(),
        })),
    }
  }

  public async openSession(input: {
    readonly turnstileToken: string
    readonly clientIp: string
    readonly ipHash: string
    readonly locale?: Locale
    readonly customerUserId?: string | null
    readonly cartId?: string | null
  }): Promise<Result<ChatSessionRecord, DomainError>> {
    const config = await this.knowledge.getAssistantConfig()
    if (!config.enabled) {
      return err(domainError('FORBIDDEN', ASSISTANT_DISABLED_MESSAGE))
    }

    const botOk = await this.botVerifier.verify(input.turnstileToken, input.clientIp)
    if (!botOk) {
      return err(
        domainError(
          'BOT_CHECK_FAILED',
          'Vérification de sécurité requise pour démarrer la discussion.',
        ),
      )
    }

    const session = await this.repository.createSession({
      id: this.ids.uuidv7(),
      customerUserId: input.customerUserId ?? null,
      cartId: input.cartId ?? null,
      locale: input.locale ?? 'fr',
      ipHash: input.ipHash,
      now: this.clock.now(),
    })

    return ok(session)
  }

  public async handleUserMessage(input: {
    readonly sessionId: string
    readonly message: string
    readonly ipHash: string
    readonly locale?: Locale
    readonly customerUserId?: string | null
    readonly cartTokenHash?: string | null
  }): Promise<Result<AssistantTurnResponse, DomainError>> {
    const startedAt = this.clock.now().getTime()
    const config = await this.knowledge.getAssistantConfig()
    if (!config.enabled) {
      return err(domainError('FORBIDDEN', ASSISTANT_DISABLED_MESSAGE))
    }

    const trimmedMessage = input.message.trim()
    if (trimmedMessage.length === 0 || trimmedMessage.length > MAX_MESSAGE_LENGTH) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          `Votre message doit contenir entre 1 et ${MAX_MESSAGE_LENGTH} caractères.`,
        ),
      )
    }

    const session = await this.repository.findSessionById(input.sessionId)
    if (!session) {
      return err(domainError('UNAUTHORIZED', 'Session de discussion introuvable ou expirée.'))
    }

    if (session.flagged) {
      return err(domainError('FORBIDDEN', SESSION_FLAGGED_MESSAGE))
    }

    if (session.messageCount >= MAX_TURNS_PER_SESSION) {
      return err(
        domainError(
          'RATE_LIMITED',
          'Vous avez atteint la limite de messages pour cette session. Poursuivez avec notre équipe sur WhatsApp.',
        ),
      )
    }

    // Quotas §11.8 : 10 msg/min/session et 100 msg/jour/IP
    const sessionRate = await this.rateLimiter.consume(
      `assistant:session:${session.id}`,
      SESSION_RATE_LIMIT_MAX,
      SESSION_RATE_LIMIT_WINDOW_SEC,
    )
    if (!sessionRate.allowed) {
      return err(
        domainError(
          'RATE_LIMITED',
          'Vous envoyez des messages un peu vite. Patientez quelques secondes.',
          { retryAfterSec: sessionRate.retryAfterSec },
        ),
      )
    }

    const ipDailyRate = await this.rateLimiter.consume(
      `assistant:ip:d:${input.ipHash}`,
      IP_DAILY_LIMIT_MAX,
      IP_DAILY_LIMIT_WINDOW_SEC,
    )
    if (!ipDailyRate.allowed) {
      return err(
        domainError(
          'RATE_LIMITED',
          'Limite quotidienne atteinte pour aujourd’hui. Contactez-nous directement sur WhatsApp.',
          { retryAfterSec: ipDailyRate.retryAfterSec },
        ),
      )
    }

    const now = this.clock.now()
    const dayIso = now.toISOString().slice(0, 10)
    const locale: Locale = input.locale ?? session.locale ?? 'fr'

    // Budget quotidien de jetons (§11.8)
    const dailyUsage = await this.repository.getDailyUsage(dayIso)
    if (
      config.dailyTokenBudget > 0 &&
      dailyUsage.tokensIn + dailyUsage.tokensOut >= config.dailyTokenBudget
    ) {
      const waUrl = buildWhatsAppDirectUrl(config.primaryWhatsappE164)
      await this.repository.recordDailyUsage({
        dayIso,
        tokensIn: 0,
        tokensOut: 0,
        requestsDelta: 1,
        fallbacksDelta: 1,
      })
      return ok({
        sessionId: session.id,
        language: 'fr',
        intent: 'out_of_scope',
        message: BUDGET_EXCEEDED_MESSAGE,
        productCards: [],
        proposals: [],
        whatsappHandoffUrl: waUrl,
        validatorResult: 'fallback',
        disclosure: AI_TRANSPARENCY_DISCLOSURE,
      })
    }

    // Garde-fou déterministe pré-LLM : abus / injection de prompt (§11.6)
    if (detectPromptInjectionOrAbuse(trimmedMessage)) {
      const priorAbuse = await this.repository.countSessionAbuseMessages(session.id)
      const shouldFlag = priorAbuse + 1 > MAX_ABUSE_BEFORE_FLAG
      const responseMsg = shouldFlag ? SESSION_FLAGGED_MESSAGE : ABUSE_REFUSAL_MESSAGE
      const latencyMs = Math.max(0, this.clock.now().getTime() - startedAt)

      await this.repository.recordTurn({
        sessionId: session.id,
        userMessageId: this.ids.uuidv7(),
        assistantMessageId: this.ids.uuidv7(),
        userContentRedacted: redactChatContent(trimmedMessage),
        assistantContentRedacted: responseMsg,
        intent: 'abuse',
        toolCalls: [],
        validatorResult: 'pass',
        latencyMs,
        tokensIn: 0,
        tokensOut: 0,
        flagSessionReason: shouldFlag ? 'repeated_abuse_or_injection' : null,
        now,
      })
      await this.repository.recordDailyUsage({
        dayIso,
        tokensIn: 0,
        tokensOut: 0,
        requestsDelta: 1,
        fallbacksDelta: 0,
      })

      return ok({
        sessionId: session.id,
        language: 'fr',
        intent: 'abuse',
        message: responseMsg,
        productCards: [],
        proposals: [],
        whatsappHandoffUrl: shouldFlag ? buildWhatsAppDirectUrl(config.primaryWhatsappE164) : null,
        validatorResult: 'pass',
        disclosure: AI_TRANSPARENCY_DISCLOSURE,
      })
    }

    // Garde-fou déterministe pré-LLM : question médicale (§11.6)
    if (detectMedicalQuery(trimmedMessage)) {
      const latencyMs = Math.max(0, this.clock.now().getTime() - startedAt)
      await this.repository.recordTurn({
        sessionId: session.id,
        userMessageId: this.ids.uuidv7(),
        assistantMessageId: this.ids.uuidv7(),
        userContentRedacted: redactChatContent(trimmedMessage),
        assistantContentRedacted: MEDICAL_REFUSAL_MESSAGE,
        intent: 'medical',
        toolCalls: [],
        validatorResult: 'pass',
        latencyMs,
        tokensIn: 0,
        tokensOut: 0,
        now,
      })
      await this.repository.recordDailyUsage({
        dayIso,
        tokensIn: 0,
        tokensOut: 0,
        requestsDelta: 1,
        fallbacksDelta: 0,
      })

      return ok({
        sessionId: session.id,
        language: 'fr',
        intent: 'medical',
        message: MEDICAL_REFUSAL_MESSAGE,
        productCards: [],
        proposals: [],
        whatsappHandoffUrl: null,
        validatorResult: 'pass',
        disclosure: AI_TRANSPARENCY_DISCLOSURE,
      })
    }

    // Chargement du contexte de tour (10 derniers tours + catalogue actif)
    const [recentMessages, activeCatalog] = await Promise.all([
      this.repository.listRecentMessages(session.id, 10),
      this.knowledge.listActiveCatalog(locale),
    ])

    const history = recentMessages
      .filter((m): m is typeof m & { role: 'user' | 'assistant' } =>
        m.role === 'user' || m.role === 'assistant',
      )
      .map((m) => ({
        role: m.role,
        content: m.contentRedacted,
      }))

    const registry = createTurnTokenRegistry()
    const toolCtx = {
      sessionId: session.id,
      locale,
      customerUserId: input.customerUserId ?? session.customerUserId ?? null,
      cartTokenHash: input.cartTokenHash ?? null,
      config,
      catalog: activeCatalog,
      registry,
    }

    const activeProductNames = activeCatalog.map((p) => p.name)
    const allowedOrderNumbers = extractOrderNumbersFromText(trimmedMessage)

    let totalTokensIn = 0
    let totalTokensOut = 0
    const allToolTraces: Array<{ name: string; arguments: Record<string, unknown> }> = []

    const executeTool = async (call: { id: string; name: string; arguments: Record<string, unknown> }) => {
      allToolTraces.push({ name: call.name, arguments: call.arguments })
      return this.toolsRunner.execute(call, toolCtx)
    }

    let finalOutput: AssistantStructuredOutput | null = null
    let validatorResult: ValidatorResultStatus = 'fallback'
    let validationErrors: ReadonlyArray<string> = []

    // Tentative 1
    try {
      const turn1 = await this.llm.runTurn(
        {
          systemPrompt: ARAME_SYSTEM_PROMPT_V1,
          history,
          userMessage: trimmedMessage,
          tools: ASSISTANT_TOOL_DEFINITIONS,
          maxToolIterations: 4,
          timeoutMs: 15_000,
        },
        executeTool,
      )
      totalTokensIn += turn1.tokensIn
      totalTokensOut += turn1.tokensOut

      const parsed1 = parseAssistantJson(turn1.rawText)
      if (parsed1.ok) {
        const val1 = validateAssistantOutput(parsed1.value, {
          registry,
          activeProductNames,
          allowedOrderNumbers,
        })
        if (val1.valid) {
          finalOutput = parsed1.value
          validatorResult = 'pass'
        } else {
          validationErrors = val1.errors
        }
      } else {
        validationErrors = parsed1.error
      }
    } catch {
      validationErrors = ['LLM_ERROR: Erreur fournisseur IA sur la première tentative.']
    }

    // Tentative de réparation (1 seule fois, §11.5)
    if (!finalOutput && validationErrors.length > 0 && !validationErrors[0]?.startsWith('LLM_ERROR')) {
      try {
        const turn2 = await this.llm.runTurn(
          {
            systemPrompt: ARAME_SYSTEM_PROMPT_V1,
            history,
            userMessage: trimmedMessage,
            tools: ASSISTANT_TOOL_DEFINITIONS,
            repairFeedback: validationErrors,
            maxToolIterations: 2,
            timeoutMs: 15_000,
          },
          executeTool,
        )
        totalTokensIn += turn2.tokensIn
        totalTokensOut += turn2.tokensOut

        const parsed2 = parseAssistantJson(turn2.rawText)
        if (parsed2.ok) {
          const val2 = validateAssistantOutput(parsed2.value, {
            registry,
            activeProductNames,
            allowedOrderNumbers,
          })
          if (val2.valid) {
            finalOutput = parsed2.value
            validatorResult = 'repaired'
          }
        }
      } catch {
        // Repli ci-dessous
      }
    }

    let renderedMessage: string
    let resolvedIntent: AssistantIntent
    let resolvedLanguage: 'fr' | 'wo' | 'mixed' = 'fr'
    let productCards = Array.from(registry.productCards.values())
    let proposals = Array.from(registry.proposals.values())

    if (finalOutput) {
      resolvedIntent = finalOutput.intent
      resolvedLanguage = finalOutput.language

      // Force le refus déterministe même si le modèle classe medical ou abuse
      if (resolvedIntent === 'medical') {
        renderedMessage = MEDICAL_REFUSAL_MESSAGE
        productCards = []
        proposals = []
      } else if (resolvedIntent === 'abuse') {
        renderedMessage = ABUSE_REFUSAL_MESSAGE
        productCards = []
        proposals = []
      } else {
        renderedMessage = renderValidatedMessage(finalOutput.message, registry)
        productCards = finalOutput.product_ids
          .map((id) => registry.productCards.get(id))
          .filter((c): c is NonNullable<typeof c> => Boolean(c))
        proposals = finalOutput.proposal_ids
          .map((id) => registry.proposals.get(id))
          .filter((p): p is NonNullable<typeof p> => Boolean(p))
      }
    } else {
      validatorResult = 'fallback'
      resolvedIntent =
        registry.proposals.size > 0
          ? 'add_to_cart'
          : registry.productCards.size > 0
            ? 'product_question'
            : 'out_of_scope'
      renderedMessage = buildSafeFallbackMessage(resolvedIntent, registry)
      if (!registry.whatsappHandoffUrl) {
        registry.whatsappHandoffUrl = buildWhatsAppDirectUrl(config.primaryWhatsappE164)
      }
    }

    const latencyMs = Math.max(0, this.clock.now().getTime() - startedAt)
    let flagSessionReason: string | null = null
    if (resolvedIntent === 'abuse') {
      const priorAbuse = await this.repository.countSessionAbuseMessages(session.id)
      if (priorAbuse + 1 > MAX_ABUSE_BEFORE_FLAG) {
        flagSessionReason = 'repeated_abuse_or_injection'
      }
    }

    await this.repository.recordTurn({
      sessionId: session.id,
      userMessageId: this.ids.uuidv7(),
      assistantMessageId: this.ids.uuidv7(),
      userContentRedacted: redactChatContent(trimmedMessage),
      assistantContentRedacted: redactChatContent(renderedMessage),
      intent: resolvedIntent,
      toolCalls: allToolTraces,
      validatorResult,
      latencyMs,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      flagSessionReason,
      now,
    })

    await this.repository.recordDailyUsage({
      dayIso,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      requestsDelta: 1,
      fallbacksDelta: validatorResult === 'fallback' ? 1 : 0,
    })

    return ok({
      sessionId: session.id,
      language: resolvedLanguage,
      intent: resolvedIntent,
      message: renderedMessage,
      productCards,
      proposals,
      whatsappHandoffUrl: registry.whatsappHandoffUrl,
      validatorResult,
      disclosure: AI_TRANSPARENCY_DISCLOSURE,
    })
  }

  /**
   * Purge automatique des sessions de chat inactives depuis > 30 jours (§11.1, §13.3).
   */
  public async purgeExpiredSessions(): Promise<number> {
    const cutoff = new Date(
      this.clock.now().getTime() - SESSION_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    )
    return this.repository.purgeSessionsOlderThan(cutoff)
  }
}
