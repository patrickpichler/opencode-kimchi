import { Plugin, Provider } from "@opencode/plugin"
import { fetchCatalog, fetchServedIds, selectModels, toModelInfo, type CatalogEntry } from "./catalog.ts"
import { readApiKey } from "./key.ts"
import { readOptions } from "./options.ts"

const CACHE_KEY = "catalog/v1"

export default Plugin.define({
  id: "kimchi",
  async setup(ctx) {
    const options = readOptions(ctx.options)

    // Resolved once at plugin load; restart OpenCode after rotating the key.
    const apiKey = readApiKey(options.command)

    const providerID = Provider.ID.make("kimchi")

    // Discovery = catalog (metadata) + served IDs (what this key can call). When the catalog is unreachable the
    // last good copy from plugin storage is used, so OpenCode keeps working offline.
    const discover = async () => {
      let catalog: CatalogEntry[]
      try {
        catalog = await fetchCatalog(options.catalogURL)
        await ctx.storage.set(CACHE_KEY, catalog)
      } catch (error) {
        const reason = (error as Error).message
        const cached = (await ctx.storage.get(CACHE_KEY)) as CatalogEntry[] | undefined
        if (!Array.isArray(cached) || cached.length === 0) {
          throw new Error(`opencode-kimchi: model discovery failed and no cache exists (${reason})`)
        }
        console.error(`opencode-kimchi: catalog fetch failed (${reason}); using cached model list`)
        catalog = cached
      }
      const served = await fetchServedIds(options.baseURL, apiKey)
      return selectModels(catalog, served, options).map((entry) => toModelInfo(providerID, entry))
    }

    // The transform callback is synchronous, so it reads from this holder; a refresh swaps the contents and
    // calls reload().
    const source = { models: await discover() }

    await ctx.provider.transform((editor) => {
      editor.add({
        info: {
          ...Provider.Info.empty(providerID),
          name: "Kimchi",
          activation: "enabled",
          package: "@opencode/ai/providers/openai-compatible",
          settings: { baseURL: options.baseURL, apiKey },
        },
        models: source.models,
      })
    })

    if (options.refreshMinutes <= 0) return

    const timer = setInterval(() => {
      void discover()
        .then(async (models) => {
          source.models = models
          await ctx.provider.reload()
        })
        .catch((error) => console.error(`opencode-kimchi: model refresh failed (${(error as Error).message})`))
    }, options.refreshMinutes * 60_000)
    // Never keep the process alive for the refresh timer alone.
    ;(timer as { unref?: () => void }).unref?.()
    return () => clearInterval(timer)
  },
})
