import { execFileSync } from "node:child_process"

/**
 * Runs the configured command (no shell) and returns its trimmed stdout as the API key.
 * Error messages deliberately never include the command's output: it may contain the secret.
 */
export function readApiKey(command: readonly string[]): string {
  const [file, ...args] = command
  if (!file) throw new Error("opencode-kimchi: key command is empty")
  let stdout: string
  try {
    stdout = execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  } catch (error) {
    const status = (error as { status?: number | null }).status
    const code = typeof status === "number" ? ` (exit ${status})` : ""
    throw new Error(`opencode-kimchi: key command "${file}" failed${code}`)
  }
  const key = stdout.trim()
  if (!key) throw new Error(`opencode-kimchi: key command "${file}" returned empty output`)
  return key
}
