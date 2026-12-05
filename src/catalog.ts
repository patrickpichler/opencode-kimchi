import { Model, type Provider } from "@opencode/plugin"
import type { Options } from "./options.ts"

const FETCH_TIMEOUT_MS = 10_000

// OpenCode brands money values at the type level only (the runtime value is a plain finite number). The brand is
// derived from Model.Info so this package does not depend on @opencode/schema directly.
type UsdPerMillionTokens = (typeof Model.Info.Type)["cost"][number]["input"]
const usd = (value: number): UsdPerMillionTokens => value as UsdPerMillionTokens

// Limits for models the gateway serves but the catalog does not describe.
export const UNLISTED_LIMITS = { context: 200_000, output: 32_000 } as const

/** A chat model as described by the Kimchi catalog. Prices are USD per million tokens. */
export type CatalogEntry = {
  id: string
  name: string
  context: number
  output: number
  image: boolean
  tools: boolean
  deprecated: boolean
  inputPrice: number
  outputPrice: number
  cacheReadPrice: number
}

// The catalog reports USD per token as decimal strings; OpenCode wants USD per million tokens.
const perMillion = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? Number((n * 1_000_000).toPrecision(6)) : 0
}

const positiveInt = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback

async function fetchJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!response.ok) {
    const { host, pathname } = new URL(url)
    throw new Error(`HTTP ${response.status} from ${host}${pathname}`)
  }
  return response.json()
}

/** Fetches the public model catalog and keeps chat models only. */
export async function fetchCatalog(catalogURL: string): Promise<CatalogEntry[]> {
  const body = (await fetchJson(catalogURL)) as { modelPrices?: Record<string, unknown>[] }
  if (!Array.isArray(body.modelPrices)) throw new Error("catalog response has no modelPrices array")
  return body.modelPrices
    .filter((m) => typeof m.model === "string" && m.model.length > 0 && (m.type === undefined || m.type === "chat"))
    .map((m) => {
      const id = m.model as string
      return {
        id,
        name: typeof m.displayName === "string" && m.displayName ? m.displayName : id,
        context: positiveInt(m.contextWindow, UNLISTED_LIMITS.context),
        output: positiveInt(m.maxOutputTokens, UNLISTED_LIMITS.output),
        image: Array.isArray(m.inputModalities) && m.inputModalities.includes("image"),
        tools: m.toolCallSupported !== false,
        deprecated: m.status === "MODEL_STATUS_DEPRECATED",
        inputPrice: perMillion(m.inputPriceUsd),
        outputPrice: perMillion(m.outputPriceUsd),
        cacheReadPrice: perMillion(m.cachedInputPriceUsd),
      }
    })
}

/**
 * IDs the gateway serves for this key (`GET {baseURL}/models`, OpenAI list format).
 * Returns undefined when it cannot be determined, so callers fall back to the whole catalog.
 */
export async function fetchServedIds(baseURL: string, apiKey: string): Promise<string[] | undefined> {
  try {
    const body = (await fetchJson(`${baseURL}/models`, { authorization: `Bearer ${apiKey}` })) as {
      data?: { id?: unknown }[]
    }
    if (!Array.isArray(body.data)) return undefined
    const ids = body.data.map((m) => m.id).filter((id): id is string => typeof id === "string" && id.length > 0)
    return ids.length > 0 ? ids : undefined
  } catch {
    return undefined
  }
}

/** Combines the catalog with the served IDs according to the options. */
export function selectModels(
  catalog: readonly CatalogEntry[],
  served: readonly string[] | undefined,
  options: Pick<Options, "includeDeprecated" | "includeUnlisted">,
): CatalogEntry[] {
  let selected = catalog.filter((entry) => options.includeDeprecated || !entry.deprecated)
  if (!served) return selected

  const servedSet = new Set(served)
  selected = selected.filter((entry) => servedSet.has(entry.id))
  if (options.includeUnlisted) {
    const known = new Set(catalog.map((entry) => entry.id))
    for (const id of new Set(served)) {
      if (known.has(id)) continue
      selected.push({
        id,
        name: id,
        ...UNLISTED_LIMITS,
        image: false,
        tools: true,
        deprecated: false,
        inputPrice: 0,
        outputPrice: 0,
        cacheReadPrice: 0,
      })
    }
  }
  return selected
}

/** Maps a catalog entry onto OpenCode's `Model.Info`. */
export function toModelInfo(providerID: Provider.ID, entry: CatalogEntry) {
  const base = Model.Info.default(providerID, Model.ID.make(entry.id))
  return {
    ...base,
    name: entry.name,
    status: entry.deprecated ? ("deprecated" as const) : ("active" as const),
    enabled: true,
    capabilities: {
      ...base.capabilities,
      tools: entry.tools,
      input: entry.image ? ["text", "image"] : ["text"],
      output: ["text"],
    },
    limit: { context: entry.context, output: entry.output },
    cost: [
      {
        input: usd(entry.inputPrice),
        output: usd(entry.outputPrice),
        cache: { read: usd(entry.cacheReadPrice), write: usd(0) },
      },
    ],
  }
}
