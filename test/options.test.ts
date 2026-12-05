import { describe, expect, test } from "bun:test"
import { DEFAULT_BASE_URL, DEFAULT_CATALOG_URL, readOptions } from "../src/options.ts"

describe("readOptions", () => {
  test("applies defaults around the required command", () => {
    expect(readOptions({ command: ["gopass", "show", "-o", "x"] })).toEqual({
      command: ["gopass", "show", "-o", "x"],
      baseURL: DEFAULT_BASE_URL,
      catalogURL: DEFAULT_CATALOG_URL,
      includeDeprecated: false,
      includeUnlisted: true,
      refreshMinutes: 60,
    })
  })

  test("accepts overrides and strips trailing slashes from baseURL", () => {
    const options = readOptions({
      command: ["op", "read", "op://v/i/c"],
      baseURL: "https://llm.eu.kimchi.dev/openai/v1//",
      includeDeprecated: true,
      includeUnlisted: false,
      refreshMinutes: 0,
    })
    expect(options.baseURL).toBe("https://llm.eu.kimchi.dev/openai/v1")
    expect(options.includeDeprecated).toBe(true)
    expect(options.includeUnlisted).toBe(false)
    expect(options.refreshMinutes).toBe(0)
  })

  test("falls back to the default for invalid refreshMinutes", () => {
    for (const refreshMinutes of [-1, Number.NaN, "5"]) {
      expect(readOptions({ command: ["x"], refreshMinutes }).refreshMinutes).toBe(60)
    }
  })

  test.each([[{}], [{ command: [] }], [{ command: "gopass show x" }], [{ command: ["gopass", ""] }], [{ command: ["gopass", 3] }]])(
    "rejects a missing or malformed command: %j",
    (raw) => {
      expect(() => readOptions(raw)).toThrow(/"command" is required/)
    },
  )
})
