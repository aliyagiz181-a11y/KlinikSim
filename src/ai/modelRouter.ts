// src/ai/modelRouter.ts
import {
  ApiError,
  GoogleGenAI,
  type Content,
  type GenerateContentConfig,
  type Schema,
} from '@google/genai';

export const HOCA_ZINCIRI: readonly string[] = [
  'gemini-4-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
];

export const HASTA_ZINCIRI: readonly string[] = [
  'gemma-4-31b-it',
  'gemma-4-26b-a4b-it',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

export type ChainName = 'teacher' | 'patient';

const CHAINS: Record<ChainName, readonly string[]> = {
  teacher: HOCA_ZINCIRI,
  patient: HASTA_ZINCIRI,
};

const COOLDOWN_MS = 5 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 90_000;

export interface GenerateRequest {
  apiKey: string;
  chain: ChainName;
  /** Tek istem ya da çok turlu sohbet geçmişi. */
  prompt: string | Content[];
  /** Yalnızca hoca zinciri: istemle birlikte gönderilen görseller. */
  images?: Array<{ mimeType: string; base64Data: string }>;
  systemInstruction?: string;
  useSearch?: boolean;
  /** Ayarlardaki özel zincir; verilmezse varsayılan kullanılır. */
  models?: readonly string[];
  temperature?: number;
  responseMimeType?: string;
  responseSchema?: Schema;
  /** false dönerse ya da hata fırlatırsa yanıt şema hatası sayılır. */
  validate?: (text: string) => boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  onStatusUpdate?: (msg: string) => void;
}

export interface GenerateResult {
  text: string;
  modelUsed: string;
  groundingUsed: boolean;
}

export interface ModelFailure {
  model: string;
  status?: number;
  message: string;
}

export class ModelRouterError extends Error {
  failures: ModelFailure[];

  constructor(
    message: string,
    failures: ModelFailure[] = [],
  ) {
    super(message);
    this.name = 'ModelRouterError';
    this.failures = failures;
  }
}

class InvalidResponseError extends Error {}

/** model adı -> cooldown başlangıcı (yalnızca bellekte) */
const cooldowns = new Map<string, number>();

export function resetCooldowns(): void {
  cooldowns.clear();
}

function pickCandidates(chain: readonly string[]): string[] {
  const now = Date.now();
  const healthy = chain.filter((m) => now - (cooldowns.get(m) ?? -Infinity) >= COOLDOWN_MS);
  if (healthy.length > 0) return healthy;
  // Hepsi soğumada: en eski cooldown'u bir kez zorla dene.
  return [...chain]
    .sort((a, b) => (cooldowns.get(a) ?? 0) - (cooldowns.get(b) ?? 0))
    .slice(0, 1);
}

const statusOf = (e: unknown): number | undefined => (e instanceof ApiError ? e.status : undefined);
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Anahtar hatası her modelde tekrarlanır; fallback yapmanın anlamı yok. */
function isAuthError(e: unknown): boolean {
  const status = statusOf(e);
  return status === 401 || (status === 400 && /api[ _-]?key/i.test(messageOf(e)));
}

function canRetryWithoutSearch(e: unknown): boolean {
  const status = statusOf(e);
  return e instanceof InvalidResponseError || status === 400 || status === 403 || status === 429;
}

function isRateLimitError(e: unknown): boolean {
  const status = statusOf(e);
  const msg = messageOf(e).toLowerCase();
  return (
    status === 429 ||
    status === 503 ||
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('exhausted')
  );
}

function buildContents(
  prompt: string | Content[],
  gemmaSystem: string | undefined,
  images: GenerateRequest['images'],
): Content[] {
  const contents: Content[] =
    typeof prompt === 'string' ? [{ role: 'user', parts: [{ text: prompt }] }] : [...prompt];
  if (images?.length) {
    const parts = images.map(({ mimeType, base64Data }) => ({
      inlineData: { mimeType, data: base64Data.replace(/^data:[^,]*;base64,/, '') },
    }));
    // Görseller son kullanıcı turuna eklenir; yoksa yeni tur açılır. Girdi değiştirilmez.
    const last = contents[contents.length - 1];
    if (last && (last.role ?? 'user') === 'user') {
      contents[contents.length - 1] = { ...last, parts: [...(last.parts ?? []), ...parts] };
    } else {
      contents.push({ role: 'user', parts });
    }
  }
  if (!gemmaSystem) return contents;

  const prefix = { text: `[SİSTEM ROLÜ VE TALİMATLARI]\n${gemmaSystem}\n[TALİMAT SONU]\n\n` };
  const first = contents[0];
  if (first && (first.role ?? 'user') === 'user') {
    contents[0] = { ...first, parts: [prefix, ...(first.parts ?? [])] };
  } else {
    contents.unshift({ role: 'user', parts: [prefix] });
  }
  return contents;
}

async function callModel(
  ai: GoogleGenAI,
  model: string,
  req: GenerateRequest,
  search: boolean,
): Promise<GenerateResult> {
  const isGemma = model.startsWith('gemma-');
  const config: GenerateContentConfig = {
    httpOptions: { timeout: req.timeoutMs ?? DEFAULT_TIMEOUT_MS },
  };
  if (req.signal) config.abortSignal = req.signal;
  if (req.temperature !== undefined) config.temperature = req.temperature;
  if (req.systemInstruction && !isGemma) config.systemInstruction = req.systemInstruction;
  // Gemma'da JSON modu garanti değil; çağıran taraf güvenli JSON ayrıştırmalı.
  if (req.responseMimeType && !isGemma) config.responseMimeType = req.responseMimeType;
  if (req.responseSchema && !isGemma) config.responseSchema = req.responseSchema;
  if (search) config.tools = [{ googleSearch: {} }];

  const response = await ai.models.generateContent({
    model,
    contents: buildContents(
      req.prompt,
      isGemma ? req.systemInstruction : undefined,
      req.chain === 'teacher' ? req.images : undefined,
    ),
    config,
  });

  const text = response.text?.trim() ?? '';
  if (!text) throw new InvalidResponseError('Model boş yanıt döndürdü.');
  if (req.validate) {
    let valid = false;
    try {
      valid = req.validate(text);
    } catch {
      valid = false;
    }
    if (!valid) throw new InvalidResponseError('Yanıt beklenen şemaya uymuyor.');
  }

  const grounding = response.candidates?.[0]?.groundingMetadata;
  const groundingUsed =
    search && Boolean(grounding?.webSearchQueries?.length || grounding?.groundingChunks?.length);

  return { text, modelUsed: model, groundingUsed };
}

async function executeGenerate(req: GenerateRequest): Promise<GenerateResult> {
  const apiKey = req.apiKey.trim();
  if (!apiKey) throw new ModelRouterError('Gemini API anahtarı girilmemiş.');

  const ai = new GoogleGenAI({ apiKey });
  const chain = req.models?.length ? req.models : CHAINS[req.chain];
  const failures: ModelFailure[] = [];

  for (const model of pickCandidates(chain)) {
    let lastError: unknown;

    for (const search of req.useSearch ? [true, false] : [false]) {
      req.signal?.throwIfAborted();
      try {
        const result = await callModel(ai, model, req, search);
        cooldowns.delete(model);
        return result;
      } catch (error) {
        if (req.signal?.aborted) throw error; // kullanıcı iptali: cooldown yok
        if (isAuthError(error)) throw new ModelRouterError('API anahtarı geçersiz.');
        lastError = error;
        if (!canRetryWithoutSearch(error)) break;
      }
    }

    cooldowns.set(model, Date.now());
    const status = statusOf(lastError);
    failures.push({
      model,
      message: messageOf(lastError),
      ...(status !== undefined && { status }),
    });
  }

  throw new ModelRouterError(
    `Hiçbir model yanıt veremedi: ${failures.map((f) => `${f.model} (${f.status ?? 'ağ/şema'})`).join(', ')}`,
    failures,
  );
}

export async function generateWithFallback(req: GenerateRequest): Promise<GenerateResult> {
  const maxRateLimitRetries = 2;
  let attempt = 0;

  while (true) {
    try {
      return await executeGenerate(req);
    } catch (error) {
      if (req.signal?.aborted) throw error;
      if (isRateLimitError(error) && attempt < maxRateLimitRetries) {
        attempt++;
        const delaySec = attempt === 1 ? 5 : 15;
        const msg = `Ücretsiz Gemini dakikalık limitine takıldın — ${delaySec} saniye içinde otomatik tekrar deneniyor...`;
        if (req.onStatusUpdate) {
          req.onStatusUpdate(msg);
        } else {
          console.warn(msg);
        }
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, delaySec * 1000);
          req.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(t);
              reject(req.signal?.reason);
            },
            { once: true },
          );
        });
        continue;
      }
      if (isRateLimitError(error)) {
        throw new ModelRouterError(
          'Ücretsiz Gemini API limitin doldu; 1 dakika bekleyip tekrar deneyebilir veya Ayarlar\'dan modeli kontrol edebilirsin.',
        );
      }
      throw error;
    }
  }
}

export interface ApiKeyTestResult {
  ok: boolean;
  message: string;
  /** Zincirlerde olup bu anahtarın model listesinde görünmeyenler. */
  missingModels: string[];
}

/** Üretim kotası harcamadan, model listesini çekerek anahtarı sınar. */
export async function testApiKey(apiKey: string): Promise<ApiKeyTestResult> {
  const key = apiKey.trim();
  if (!key) return { ok: false, message: 'API anahtarı boş.', missingModels: [] };

  try {
    const ai = new GoogleGenAI({ apiKey: key });
    const available = new Set<string>();
    const pager = await ai.models.list({ config: { pageSize: 1000 } });
    for await (const model of pager) {
      if (model.name) available.add(model.name.replace(/^models\//, ''));
    }
    resetCooldowns();
    const missingModels = [...HOCA_ZINCIRI, ...HASTA_ZINCIRI].filter((m) => !available.has(m));
    return { ok: true, message: 'API anahtarı geçerli.', missingModels };
  } catch (error) {
    const message = isAuthError(error)
      ? 'API anahtarı geçersiz.'
      : `Bağlantı testi başarısız: ${messageOf(error)}`;
    return { ok: false, message, missingModels: [] };
  }
}
