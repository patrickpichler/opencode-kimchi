import { describe, expect, test } from "bun:test"
import { readApiKey } from "../src/key.ts"

describe("readApiKey", () => {
  test("returns trimmed stdout", () => {
    expect(readApiKey(["sh", "-c", "printf 'abc123\\n\\n'"])).toBe("abc123")
  })

  test("does not interpret the command through a shell", () => {
    // If a shell were involved, $(...) would be expanded; here it is passed to printf verbatim.
    expect(readApiKey(["printf", "%s", "$(echo expanded)"])).toBe("$(echo expanded)")
  })

  test("reports the exit code but never the command's output", () => {
    const run = () => readApiKey(["sh", "-c", "echo TOPSECRET; echo TOPSECRET >&2; exit 3"])
    expect(run).toThrow('key command "sh" failed (exit 3)')
    try {
      run()
    } catch (error) {
      expect((error as Error).message).not.toContain("TOPSECRET")
    }
  })

  test("fails when the command does not exist", () => {
    expect(() => readApiKey(["definitely-not-a-real-command-xyz"])).toThrow('key command "definitely-not-a-real-command-xyz" failed')
  })

  test("fails on empty output", () => {
    expect(() => readApiKey(["sh", "-c", "true"])).toThrow("returned empty output")
  })
})
