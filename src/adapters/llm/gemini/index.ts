import { GoogleGenAI, type Interactions } from '@google/genai'
import {
  ASSISTANT_OUTPUT_JSON_SCHEMA,
  type AssistantLlmPort,
  type AssistantLlmTurnInput,
  type AssistantLlmTurnResult,
  type AssistantToolExecutor,
} from '@/modules/assistant'

type InteractionStep = NonNullable<Interactions.Interaction['steps']>[number]
type FunctionToolDecl = {
  type: 'function'
  name: string
  description: string
  parameters: Record<string, unknown>
}

/**
 * Adaptateur officiel Gemini 3.1 Flash-Lite (§11.1, ADR-012, ADR-019).
 * - Utilise l'Interactions API stable `v1` du SDK `@google/genai >= 3.5.0`.
 * - `store: false` obligatoire pour ne pas conserver les conversations 55 jours côté Google.
 * - Une seule clé API (offre payante), zéro rotation de clés.
 */
export class GeminiAssistantLlmAdapter implements AssistantLlmPort {
  private readonly client: GoogleGenAI

  constructor(
    apiKey: string,
    private readonly model: string = 'gemini-3.1-flash-lite',
  ) {
    this.client = new GoogleGenAI({ apiKey })
  }

  public async runTurn(
    input: AssistantLlmTurnInput,
    executeTool: AssistantToolExecutor,
  ): Promise<AssistantLlmTurnResult> {
    const maxIterations = input.maxToolIterations ?? 4
    const timeoutMs = input.timeoutMs ?? 15_000

    const functionTools: FunctionToolDecl[] = input.tools.map((tool) => ({
      type: 'function',
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    }))

    const steps: InteractionStep[] = []
    for (const turn of input.history) {
      if (turn.role === 'user') {
        steps.push({
          type: 'user_input',
          content: [{ type: 'text', text: turn.content }],
        })
      } else {
        steps.push({
          type: 'model_output',
          content: [{ type: 'text', text: turn.content }],
        })
      }
    }

    const userText = input.repairFeedback?.length
      ? `${input.userMessage}\n\n[CORRECTION VALIDATEUR SERVEUR — corrigez ces erreurs sans inventer de chiffres] :\n- ${input.repairFeedback.join('\n- ')}`
      : input.userMessage

    steps.push({
      type: 'user_input',
      content: [{ type: 'text', text: userText }],
    })

    const toolCallsTrace: Array<{ name: string; arguments: Record<string, unknown> }> = []
    let totalTokensIn = 0
    let totalTokensOut = 0

    for (let iter = 0; iter <= maxIterations; iter += 1) {
      const interaction = await this.client.interactions.create(
        {
          model: this.model,
          store: false,
          system_instruction: input.systemPrompt,
          input: steps,
          tools: functionTools,
          response_format: ASSISTANT_OUTPUT_JSON_SCHEMA as unknown as Record<string, unknown>,
          generation_config: {
            temperature: 0.2,
            max_output_tokens: 600,
          },
        },
        {
          timeout: timeoutMs,
        },
      )

      totalTokensIn += interaction.usage?.total_input_tokens ?? 0
      totalTokensOut += interaction.usage?.total_output_tokens ?? 0

      const returnedSteps = interaction.steps ?? []
      const functionCalls = returnedSteps.filter(
        (s): s is Extract<InteractionStep, { type: 'function_call' }> => s.type === 'function_call',
      )

      if (functionCalls.length === 0 || iter === maxIterations) {
        const rawText = interaction.output_text ?? ''
        return {
          rawText,
          toolCallsTrace,
          tokensIn: totalTokensIn,
          tokensOut: totalTokensOut,
        }
      }

      // Réinjecte les étapes du modèle (pensées + appels de fonction) puis les résultats d'outils
      for (const s of returnedSteps) {
        steps.push(s)
      }

      for (const fc of functionCalls) {
        const args =
          fc.arguments && typeof fc.arguments === 'object'
            ? (fc.arguments as Record<string, unknown>)
            : {}
        toolCallsTrace.push({ name: fc.name, arguments: args })
        const result = await executeTool({
          id: fc.id,
          name: fc.name,
          arguments: args,
        })
        steps.push({
          type: 'function_result',
          call_id: fc.id,
          name: fc.name,
          result: JSON.stringify(result),
        })
      }
    }

    return {
      rawText: '',
      toolCallsTrace,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
    }
  }
}
