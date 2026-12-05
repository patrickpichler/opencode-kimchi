import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { Provider } from "@opencode/plugin"
import {
  fetchCatalog,
  fetchServedIds,
  selectModels,
  toModelInfo,
  UNLISTED_LIMITS,
  type CatalogEntry,
} from "../src/catalog.ts"
import { KEY, startGateway, type Gateway } from "./helpers.ts"

let gateway: Gateway
let catalog: CatalogEntry[]

beforeAll(async () => {
  gateway = startGateway({ served: ["glm-5.3", "kimi-k3.1-pro", "some-external-model", "glm-5.3"] })
  catalog = await fetchCatalog(gateway.catalogURL)
})
afterAll(() => gateway.stop())

describe("fetchCatalog", () => {
  test("parses every chat model from the catalog fixture", () => {
    expect(catalog).toHaveLength(11)
    expect(catalog.map((m) => m.id)).toContain("kimi-k3.1-pro")
  })

  test("converts per-token prices to USD per million tokens", () => {
    const glm = catalog.find((m) => m.id === "glm-5.3")!
    expect(glm.inputPrice).toBe(1.4)
    expect(glm.outputPrice).toBe(4.4)
    expect(glm.cacheReadPrice).toBe(0.14)
  })

  test("reads limits, modalities, tool support and deprecation", () => {
    const flash = catalog.find((m) => m.id === "glm-5.3-flash")!
    expect(flash).toMatchObject({ name: "GLM-5.3-Flash", context: 1_048_576, output: 131_072, image: true, tools: true })
    expect(catalog.find((m) => m.id === "glm-5.3")!.image).toBe(false)
    expect(catalog.filter((m) => m.deprecated).map((m) => m.id).sort()).toEqual(["kimi-k3", "minimax-m3"])
  })

  test("fails clearly on HTTP errors", async () => {
    await expect(fetchCatalog(gateway.deadURL)).rejects.toThrow(/HTTP 404/)
  })
})

describe("fetchServedIds", () => {
  test("returns the IDs the gateway lists for the key", async () => {
    const ids = await fetchServedIds(gateway.baseURL, KEY)
    expect(ids).toEqual(["glm-5.3", "kimi-k3.1-pro", "some-external-model", "glm-5.3"])
  })

  test("returns undefined when the key is rejected", async () => {
    expect(await fetchServedIds(gateway.baseURL, "wrong")).toBeUndefined()
  })

  test("returns undefined when the gateway is unreachable", async () => {
    expect(await fetchServedIds("http://localhost:1/openai/v1", KEY)).toBeUndefined()
  })
})

describe("selectModels", () => {
  const defaults = { includeDeprecated: false, includeUnlisted: true }

  test("hides deprecated models by default and shows them on request", () => {
    expect(selectModels(catalog, undefined, defaults)).toHaveLength(9)
    expect(selectModels(catalog, undefined, { ...defaults, includeDeprecated: true })).toHaveLength(11)
  })

  test("restricts to served IDs and adds unlisted ones with conservative limits, once", () => {
    const selected = selectModels(catalog, ["glm-5.3", "kimi-k3.1-pro", "x-ext", "x-ext"], defaults)
    expect(selected.map((m) => m.id)).toEqual(["glm-5.3", "kimi-k3.1-pro", "x-ext"])
    const unlisted = selected.find((m) => m.id === "x-ext")!
    expect(unlisted).toMatchObject({ name: "x-ext", ...UNLISTED_LIMITS, image: false, tools: true, inputPrice: 0 })
  })

  test("can skip unlisted models", () => {
    const selected = selectModels(catalog, ["glm-5.3", "x-ext"], { ...defaults, includeUnlisted: false })
    expect(selected.map((m) => m.id)).toEqual(["glm-5.3"])
  })

  test("does not resurrect a deprecated model just because it is served", () => {
    const selected = selectModels(catalog, ["kimi-k3", "glm-5.3"], defaults)
    expect(selected.map((m) => m.id)).toEqual(["glm-5.3"])
  })
})

describe("toModelInfo", () => {
  test("maps a catalog entry onto Model.Info", () => {
    const entry = catalog.find((m) => m.id === "glm-5.3-flash")!
    const info = toModelInfo(Provider.ID.make("kimchi"), entry)
    expect(String(info.id)).toBe("glm-5.3-flash")
    expect(String(info.providerID)).toBe("kimchi")
    expect(String(info.name)).toBe("GLM-5.3-Flash")
    expect(info.status).toBe("active")
    expect(info.limit).toEqual({ context: 1_048_576, output: 131_072 })
    expect(info.capabilities).toMatchObject({ tools: true, input: ["text", "image"], output: ["text"] })
    const [cost] = info.cost
    expect([cost?.input, cost?.output, cost?.cache.read, cost?.cache.write].map(Number)).toEqual([0.15, 0.5, 0.03, 0])
    expect(info.cost).toHaveLength(1)
  })

  test("marks deprecated models", () => {
    const entry = catalog.find((m) => m.id === "kimi-k3")!
    expect(toModelInfo(Provider.ID.make("kimchi"), entry).status).toBe("deprecated")
  })
})
