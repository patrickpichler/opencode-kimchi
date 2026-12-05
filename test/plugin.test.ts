import { afterEach, describe, expect, spyOn, test } from "bun:test"
import plugin from "../src/index.ts"
import { KEY, keyCommand, makeContext, modelIds, startGateway, type Gateway } from "./helpers.ts"

let gateway: Gateway
afterEach(() => gateway?.stop())

const run = (ctx: any) => (plugin as unknown as { setup: (ctx: any) => Promise<unknown> }).setup(ctx)

describe("plugin setup", () => {
  test("has the expected plugin id", () => {
    expect((plugin as unknown as { id: string }).id).toBe("kimchi")
  })

  test("registers a Kimchi provider with the endpoint and the key from the command", async () => {
    gateway = startGateway({ served: ["glm-5.3"] })
    const { ctx, registered } = makeContext({ command: keyCommand, baseURL: gateway.baseURL, catalogURL: gateway.catalogURL, refreshMinutes: 0 })
    await run(ctx)

    expect(registered).toHaveLength(1)
    const { info } = registered[0]!
    expect(info).toMatchObject({
      id: "kimchi",
      name: "Kimchi",
      activation: "enabled",
      package: "@opencode/ai/providers/openai-compatible",
      settings: { baseURL: gateway.baseURL, apiKey: KEY },
    })
  })

  test("lists the catalog's active models when the served list is unavailable", async () => {
    gateway = startGateway({ modelsStatus: 500 })
    const { ctx, registered } = makeContext({ command: keyCommand, baseURL: gateway.baseURL, catalogURL: gateway.catalogURL, refreshMinutes: 0 })
    await run(ctx)
    expect(modelIds(registered)).toHaveLength(9)
    expect(modelIds(registered)).not.toContain("kimi-k3")
  })

  test("restricts to served models and includes unlisted ones", async () => {
    gateway = startGateway({ served: ["glm-5.3", "kimi-k3.1-pro", "external-x"] })
    const { ctx, registered } = makeContext({ command: keyCommand, baseURL: gateway.baseURL, catalogURL: gateway.catalogURL, refreshMinutes: 0 })
    await run(ctx)
    expect(modelIds(registered).sort()).toEqual(["external-x", "glm-5.3", "kimi-k3.1-pro"])
  })

  test("falls back to the cached catalog when the catalog endpoint fails", async () => {
    gateway = startGateway({ served: ["glm-5.3"] })
    const store = new Map<string, unknown>()
    const first = makeContext({ command: keyCommand, baseURL: gateway.baseURL, catalogURL: gateway.catalogURL, refreshMinutes: 0 }, store)
    await run(first.ctx)

    const error = spyOn(console, "error").mockImplementation(() => {})
    const second = makeContext({ command: keyCommand, baseURL: gateway.baseURL, catalogURL: gateway.deadURL, refreshMinutes: 0 }, store)
    await run(second.ctx)
    expect(modelIds(second.registered)).toEqual(modelIds(first.registered))
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })

  test("fails with a clear error when discovery fails and nothing is cached", async () => {
    gateway = startGateway()
    const { ctx } = makeContext({ command: keyCommand, baseURL: gateway.baseURL, catalogURL: gateway.deadURL, refreshMinutes: 0 })
    await expect(run(ctx)).rejects.toThrow(/model discovery failed and no cache exists \(HTTP 404/)
  })

  test("fails before any network access when the command option is missing", async () => {
    const { ctx, registered } = makeContext({ refreshMinutes: 0 })
    await expect(run(ctx)).rejects.toThrow(/"command" is required/)
    expect(registered).toHaveLength(0)
  })

  test("never leaks the key command's output in errors", async () => {
    const { ctx } = makeContext({ command: ["sh", "-c", "echo TOPSECRET >&2; exit 2"], refreshMinutes: 0 })
    const failure = await run(ctx).catch((e: Error) => e)
    expect((failure as Error).message).toContain("(exit 2)")
    expect((failure as Error).message).not.toContain("TOPSECRET")
  })

  test("returns a cleanup function only when refreshing is enabled", async () => {
    gateway = startGateway({ served: ["glm-5.3"] })
    const off = makeContext({ command: keyCommand, baseURL: gateway.baseURL, catalogURL: gateway.catalogURL, refreshMinutes: 0 })
    expect(await run(off.ctx)).toBeUndefined()

    const on = makeContext({ command: keyCommand, baseURL: gateway.baseURL, catalogURL: gateway.catalogURL, refreshMinutes: 60 })
    const cleanup = await run(on.ctx)
    expect(typeof cleanup).toBe("function")
    ;(cleanup as () => void)()
  })
})
