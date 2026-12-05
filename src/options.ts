export const DEFAULT_BASE_URL = "https://llm.kimchi.dev/openai/v1"
export const DEFAULT_CATALOG_URL = "https://app.kimchi.dev/api/ai-optimizer/v1beta/model-prices"
export const DEFAULT_REFRESH_MINUTES = 60

export type Options = {
  /** argv of a command that prints the Kimchi API key on stdout. Run without a shell. */
  command: string[]
  /** OpenAI-compatible gateway endpoint. */
  baseURL: string
  /** Public model catalog used for model metadata (limits, modalities, prices). */
  catalogURL: string
  /** Also list models the catalog marks as deprecated. */
  includeDeprecated: boolean
  /** Also list models the gateway serves for this key that the catalog does not describe. */
  includeUnlisted: boolean
  /** Re-discover models this often. 0 disables refreshing. */
  refreshMinutes: number
}

const str = (value: unknown, fallback: string): string => (typeof value === "string" && value ? value : fallback)
const bool = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback)

export function readOptions(raw: Readonly<Record<string, unknown>>): Options {
  const { command } = raw
  if (!Array.isArray(command) || command.length === 0 || !command.every((p) => typeof p === "string" && p.length > 0)) {
    throw new Error(
      'opencode-kimchi: option "command" is required: a non-empty array of strings that prints the API key, ' +
        'e.g. { "package": "<this plugin>", "options": { "command": ["gopass", "show", "-o", "<entry>"] } }',
    )
  }
  const refresh = raw.refreshMinutes
  return {
    command: command as string[],
    baseURL: str(raw.baseURL, DEFAULT_BASE_URL).replace(/\/+$/, ""),
    catalogURL: str(raw.catalogURL, DEFAULT_CATALOG_URL),
    includeDeprecated: bool(raw.includeDeprecated, false),
    includeUnlisted: bool(raw.includeUnlisted, true),
    refreshMinutes: typeof refresh === "number" && Number.isFinite(refresh) && refresh >= 0 ? refresh : DEFAULT_REFRESH_MINUTES,
  }
}
