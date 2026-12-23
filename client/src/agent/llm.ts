/** A language model the AI mayor can talk to: one running in the browser on WebGPU, or a local server. */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompleteOptions {
  /** A JSON schema to hold the answer to, where the engine supports it. */
  schema?: object;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LlmEngine {
  readonly label: string;
  complete(messages: ChatMessage[], options?: CompleteOptions): Promise<string>;
  dispose(): void;
}

export interface LoadProgress {
  /** 0..1 */
  progress: number;
  text: string;
}

/** Models from WebLLM's catalogue that are small enough for a gaming laptop and good at following a JSON format. */
export const WEBGPU_MODELS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'Qwen2.5-3B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 3B (≈2.5 GB, recommended)' },
  { id: 'Qwen2.5-7B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 7B (≈5 GB, best plans)' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 1.5B (≈1.3 GB, fastest)' },
  { id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 3B (≈2.3 GB)' },
  { id: 'Phi-3.5-mini-instruct-q4f16_1-MLC', label: 'Phi 3.5 mini (≈3.7 GB)' },
  { id: 'Qwen3-4B-q4f16_1-MLC', label: 'Qwen 3 4B (≈3.4 GB)' },
];

/** Room for the system prompt, the town report and the plan. */
const CONTEXT_WINDOW = 8192;

export async function webGpuAvailable(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

/** Whether a WebLLM model's weights are already in the browser cache, so loading it downloads nothing. */
export async function webGpuModelCached(modelId: string): Promise<boolean> {
  try {
    const webllm = await import('@mlc-ai/web-llm');
    return await webllm.hasModelInCache(modelId);
  } catch {
    return false;
  }
}

/**
 * Downloads (the first time; the browser caches it after) and starts a WebLLM model in a worker.
 * The library is loaded only now, so players who never use the AI mayor never download it.
 */
export async function loadWebGpuModel(modelId: string, onProgress: (p: LoadProgress) => void): Promise<LlmEngine> {
  const webllm = await import('@mlc-ai/web-llm');
  const worker = new Worker(new URL('./llmWorker.ts', import.meta.url), { type: 'module' });
  let engine: import('@mlc-ai/web-llm').WebWorkerMLCEngine;
  try {
    engine = await webllm.CreateWebWorkerMLCEngine(
      worker, modelId,
      { initProgressCallback: report => onProgress({ progress: report.progress, text: report.text }) },
      { context_window_size: CONTEXT_WINDOW },
    );
  } catch (error) {
    worker.terminate();
    throw error;
  }
  return {
    label: modelId.replace(/-q4f16_1-MLC$/, ''),
    async complete(messages, { schema, maxTokens = 900, signal } = {}) {
      const stop = () => engine.interruptGenerate();
      signal?.addEventListener('abort', stop);
      try {
        const reply = await engine.chat.completions.create({
          messages,
          temperature: 0.3,
          max_tokens: maxTokens,
          ...(schema ? { response_format: { type: 'json_object' as const, schema: JSON.stringify(schema) } } : {}),
          // Qwen 3 thinks out loud by default; the plan is all that is wanted.
          extra_body: { enable_thinking: false },
        });
        if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
        return reply.choices[0]?.message?.content ?? '';
      } finally {
        signal?.removeEventListener('abort', stop);
      }
    },
    dispose() {
      void engine.unload().finally(() => worker.terminate());
    },
  };
}

/**
 * The reason in a failed answer's body, readable in the chat: the message of a JSON error, the
 * title or text of an HTML page, never the markup itself. Empty (or ": reason") for the error line.
 */
export function serverReason(body: string): string {
  let reason = '';
  try {
    const data = JSON.parse(body) as { error?: string | { message?: string }; message?: string; detail?: string };
    const error = data?.error;
    reason = (typeof error === 'string' ? error : error?.message) ?? data?.message ?? data?.detail ?? '';
    if (typeof reason !== 'string') reason = '';
  } catch {
    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1];
    reason = title ?? body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ');
  }
  reason = reason.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  return reason ? `: ${reason.slice(0, 160)}` : '';
}

/**
 * A model served on this machine with an OpenAI-style API: Ollama (http://localhost:11434/v1),
 * LM Studio (http://localhost:1234/v1), llama.cpp's server and others. The server must allow
 * requests from the game's page (for Ollama, set OLLAMA_ORIGINS).
 */
export function openAiCompatibleModel(baseUrl: string, model: string, apiKey = ''): LlmEngine {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const post = async (body: object, signal?: AbortSignal) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
    body: JSON.stringify(body),
    signal,
  });
  return {
    label: model,
    async complete(messages, { schema, maxTokens = 900, signal } = {}) {
      const base = { model, messages, temperature: 0.3, max_tokens: maxTokens, stream: false };
      let res = await post(schema ? { ...base, response_format: { type: 'json_schema', json_schema: { name: 'plan', schema } } } : base, signal);
      // Older servers don't know JSON schemas: ask again without one, the parser copes.
      if (!res.ok && schema && res.status >= 400 && res.status < 500) res = await post(base, signal);
      if (!res.ok) throw new Error(`The model server answered ${res.status}${serverReason(await res.text())}`);
      const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
      return data.choices?.[0]?.message?.content ?? '';
    },
    dispose() {},
  };
}
