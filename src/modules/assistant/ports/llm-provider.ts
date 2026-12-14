export interface LlmToolDefinition {
  readonly name: string
  readonly description: string
  readonly parametersSchema: Record<string, unknown>
}

export interface LlmMessage {
  readonly role: 'user' | 'assistant' | 'tool'
  readonly content: string
  readonly toolName?: string
  readonly toolCallId?: string
}

export interface LlmRequest {
  readonly systemInstruction: string
  readonly messages: ReadonlyArray<LlmMessage>
  readonly tools?: ReadonlyArray<LlmToolDefinition>
  readonly responseSchema?: Record<string, unknown>
  readonly temperature: number
  readonly maxOutputTokens: number
  readonly timeoutMs: number
}

export interface LlmToolCall {
  readonly id: string
  readonly name: string
  readonly args: Record<string, unknown>
}

export interface LlmUsage {
  readonly tokensIn: number
  readonly tokensOut: number
}

export interface LlmResponse {
  readonly kind: 'tool_calls' | 'json'
  readonly toolCalls?: ReadonlyArray<LlmToolCall>
  readonly json?: unknown
  readonly rawText?: string
  readonly usage: LlmUsage
}

export interface LlmProvider {
  readonly modelId: string
  generate(request: LlmRequest): Promise<LlmResponse>
}
