export interface AssistantToolDefinition {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
}

export interface AssistantToolCall {
  readonly id: string
  readonly name: string
  readonly arguments: Record<string, unknown>
}

export interface AssistantHistoryTurn {
  readonly role: 'user' | 'assistant'
  readonly content: string
}

export interface AssistantLlmTurnInput {
  readonly systemPrompt: string
  readonly history: ReadonlyArray<AssistantHistoryTurn>
  readonly userMessage: string
  readonly tools: ReadonlyArray<AssistantToolDefinition>
  readonly repairFeedback?: ReadonlyArray<string>
  readonly maxToolIterations?: number
  readonly timeoutMs?: number
}

export type AssistantToolExecutor = (
  call: AssistantToolCall,
) => Promise<Record<string, unknown>>

export interface AssistantLlmTurnResult {
  readonly rawText: string
  readonly toolCallsTrace: ReadonlyArray<{
    readonly name: string
    readonly arguments: Record<string, unknown>
  }>
  readonly tokensIn: number
  readonly tokensOut: number
}

export interface AssistantLlmPort {
  runTurn(
    input: AssistantLlmTurnInput,
    executeTool: AssistantToolExecutor,
  ): Promise<AssistantLlmTurnResult>
}
