import fixture from "./fixtures/model-prices.json"

export const KEY = "test-secret-key"

/** Command that prints the test key without involving a shell. */
export const keyCommand = ["printf", "%s", KEY]

export type Gateway = {
  baseURL: string
  catalogURL: string
  deadURL: string
  stop: () => void
}

/**
 * Local stand-in for the Kimchi endpoints: the public catalog (fixture copied from the live endpoint) and an
 * authenticated OpenAI-style `/models` listing.
 */
export function startGateway(options: { served?: string[]; modelsStatus?: number } = {}): Gateway {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === "/catalog") return Response.json(fixture)
      if (pathname === "/openai/v1/models") {
        if (options.modelsStatus) return new Response("error", { status: options.modelsStatus })
        if (request.headers.get("authorization") !== `Bearer ${KEY}`) return new Response("no", { status: 401 })
        return Response.json({ data: (options.served ?? []).map((id) => ({ id })) })
      }
      return new Response("not found", { status: 404 })
    },
  })
  const origin = `http://localhost:${server.port}`
  return {
    baseURL: `${origin}/openai/v1`,
    catalogURL: `${origin}/catalog`,
    deadURL: `${origin}/dead`,
    stop: () => void server.stop(true),
  }
}

/** Minimal plugin context: records what the plugin registers and backs `storage` with a Map. */
export function makeContext(options: Record<string, unknown>, store = new Map<string, unknown>()) {
  const registered: { info: any; models: any[] }[] = []
  const calls = { reload: 0 }
  const ctx = {
    options,
    storage: {
      get: async (key: string) => store.get(key),
      set: async (key: string, value: unknown) => void store.set(key, value),
    },
    provider: {
      transform: async (callback: (editor: { add: (input: { info: any; models: any[] }) => void }) => void) => {
        callback({ add: (input) => registered.push(input) })
      },
      reload: async () => void (calls.reload += 1),
    },
  } as any
  return { ctx, registered, calls, store }
}

export const modelIds = (registered: { models: any[] }[]) => (registered[0]?.models ?? []).map((m) => m.id as string)
