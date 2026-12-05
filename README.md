# opencode-kimchi-provider

An [OpenCode](https://opencode.ai) plugin that adds the [Kimchi](https://kimchi.dev) inference gateway as a provider.

- **Direct connection.** Talks to Kimchi's OpenAI-compatible endpoint (`https://llm.kimchi.dev/openai/v1`). No proxy and no router in between.
- **Every model, discovered at runtime.** Kimi, GLM, DeepSeek, MiniMax, Gemma and whatever Kimchi adds next show up without a config change. Context limits, output limits, image input, tool support and prices come from Kimchi's public model catalog.
- **No secret in your config.** The API key is read from a command you choose (`gopass`, `op`, `pass`, the macOS Keychain, an environment variable, …). It is never written to disk by this plugin.

Example output (the list depends on your key and on what Kimchi currently offers):

```
$ opencode models | grep kimchi
kimchi/deepseek-v4-flash-0731
kimchi/deepseek-v4.1-flash-1017
kimchi/glm-5.3
kimchi/glm-5.3-flash
kimchi/kimi-k3.1-pro
…
```

## Requirements

- OpenCode 2.x (the plugin uses the `@opencode/plugin` v2 API, built and type-checked against 2.4.5).
- A Kimchi API key from <https://app.kimchi.dev/settings>.
- A command that prints that key on stdout.

## Install

The plugin is installed straight from GitHub. It is not published to npm.

Add it to your OpenCode config, `~/.config/opencode/opencode.json`. Use the object form, because the plugin needs the `command` option:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "model": "kimchi/kimi-k3.1-pro",
  "plugins": [
    {
      "package": "github:patrickpichler/opencode-kimchi#v0.1.0",
      "options": {
        "command": ["gopass", "show", "-o", "kimchi/api-key"]
      }
    }
  ]
}
```

OpenCode installs missing package plugins in the background on startup. Restart it (`opencode service restart`) and check:

```sh
opencode models | grep kimchi
opencode run -m kimchi/glm-5.3-flash "say hi"
```

### Choosing what to install

The part after `#` decides which revision you get and whether it updates itself ([OpenCode docs](https://opencode.ai/docs/plugins#manage)):

| Spec | Behaviour |
| --- | --- |
| `github:patrickpichler/opencode-kimchi#v0.1.0` | Pinned to a release tag. Recommended. |
| `github:patrickpichler/opencode-kimchi#main` | Follows the `main` branch. OpenCode checks for a newer commit on startup and every 24 hours. |
| `github:patrickpichler/opencode-kimchi` | Stays on whatever it first installed. `opencode plugin check` reports updates and `opencode plugin update` installs them. |
| `github:patrickpichler/opencode-kimchi#<full-commit-sha>` | Pinned to an exact commit. |

Private repository, using your existing Git credentials:

```jsonc
{ "package": "git+ssh://git@github.com/patrickpichler/opencode-kimchi.git#v0.1.0", "options": { "command": ["…"] } }
```

Local checkout (the path must be the directory that contains `package.json`):

```jsonc
{ "package": "/absolute/path/to/opencode-kimchi", "options": { "command": ["…"] } }
```

`opencode plugin add github:patrickpichler/opencode-kimchi` also installs it, but OpenCode's documented CLI has no way to set plugin options. Whichever way you install it, make sure the entry in your config has the `options.command` shown above.

The plugin has one runtime dependency, `@opencode/plugin`, which is fetched from the npm registry like any other dependency. Nothing needs to be published.

### Releasing a new version

```sh
# bump "version" in package.json, commit, then:
git tag v0.1.1
git push origin main --tags
```

Users who pinned a tag change it to `#v0.1.1` and restart OpenCode.

## Options

| Option | Required | Default | Description |
| --- | --- | --- | --- |
| `command` | **yes** | – | Command, as an array of arguments, that prints the API key on stdout. |
| `baseURL` | no | `https://llm.kimchi.dev/openai/v1` | OpenAI-compatible gateway. EU region: `https://llm.eu.kimchi.dev/openai/v1`. |
| `catalogURL` | no | `https://app.kimchi.dev/api/ai-optimizer/v1beta/model-prices` | Public model catalog used for model metadata. |
| `includeDeprecated` | no | `false` | Also list models the catalog marks as deprecated (they are shown with status `deprecated`). |
| `includeUnlisted` | no | `true` | Also list models the gateway serves for your key that the catalog does not describe (for example external providers). They get conservative defaults: 200,000 context, 32,000 output, text input, no pricing. |
| `refreshMinutes` | no | `60` | Re-discover models this often. `0` disables refreshing. |

### The key command

`command` is executed directly, **without a shell**: write each argument as its own array element. Pipes, redirects and `$(...)` do not work inside it. If you need them, wrap them yourself, e.g. `["sh", "-c", "…"]`.

The command's stdout, trimmed, is the key. Examples:

| Source | `command` |
| --- | --- |
| gopass | `["gopass", "show", "-o", "kimchi/api-key"]` |
| 1Password CLI | `["op", "read", "op://Vault/Kimchi/credential"]` |
| macOS Keychain | `["security", "find-generic-password", "-a", "<account>", "-s", "kimchi-api-key", "-w"]` |
| Environment variable | `["printenv", "KIMCHI_API_KEY"]` |
| pass | `["pass", "show", "kimchi/api-key"]` (prints the whole entry; keep the key alone on the first line and use a single-line entry) |

## How it works

On startup the plugin:

1. Runs your key command once.
2. Fetches Kimchi's public model catalog for each model's name, limits, modalities, tool support, status and per-million-token prices.
3. Calls `GET {baseURL}/models` with your key to find out which models your key can actually use, and restricts the list to those. If that call fails or returns nothing, it falls back to the whole catalog.
4. Registers a `kimchi` provider with the resulting models, using OpenCode's `@opencode/ai/providers/openai-compatible` package.

It repeats steps 2–4 every `refreshMinutes` and reloads the provider, so newly released models appear without restarting OpenCode. The last good catalog is cached in the plugin's storage, so OpenCode keeps working when the catalog endpoint is unreachable. If discovery fails and nothing is cached, the plugin fails to load and says why.

Models are addressed as `kimchi/<model-id>`, for example `kimchi/glm-5.3` or `kimchi/kimi-k3.1-pro`. Use them anywhere OpenCode accepts a model, such as the `model` setting, agents and commands.

## Security notes

- The key lives in memory only. The plugin does not write it to disk, log it, or put it in error messages: when the key command fails, only its name and exit code are reported.
- The command is run with `execFile`, not a shell, so an option value cannot inject shell syntax.
- OpenCode plugins run with full access to your machine, and so does the key command. Only install plugins you trust, and read this one first. It is about 270 lines of TypeScript.
- The key is read once at startup. After rotating it, restart OpenCode (`opencode service restart`).

## Limitations and troubleshooting

- **Nothing is listed under `kimchi/`.** OpenCode logs plugin load errors in its server log. The usual cause is a missing or failing `command`.
- **gopass or `op` prompts for a passphrase.** The plugin runs the command with no stdin. Prompts that need a terminal cannot be answered. Use an agent (gpg-agent with a graphical pinentry, 1Password's biometric unlock) or unlock your store before starting OpenCode.
- **The model list is longer or shorter than expected.** Model access depends on your key. With `includeUnlisted: false` only models that appear in the catalog are listed.
- **`GET /models` is assumed to use the OpenAI list format** (`{"data":[{"id":"…"}]}`). If your gateway answers differently, the plugin cannot filter by access and lists the whole catalog instead.
- **Not covered here:** per-model reasoning variants. Models are registered with the defaults OpenCode derives for the provider package.

## Development

```sh
npm install
npm run typecheck   # tsc against the real @opencode/plugin types
npm test            # unit tests against a local mock gateway; no network or real key needed
```

`npm test` runs the test suite with [Bun](https://bun.sh)'s test runner (`bun test`), so Bun must be on your `PATH` to run the tests. Installing and type-checking need only Node and npm.

Layout:

```
src/index.ts      plugin entry: wiring, discovery, refresh
src/options.ts    option parsing and defaults
src/key.ts        runs the key command
src/catalog.ts    catalog + /models fetching, model selection, Model.Info mapping
test/             tests (bun:test); fixtures/model-prices.json is a copy of the live catalog
```
