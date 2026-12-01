/**
 * A folder held in memory, answered as if a server held it (#1604): `world.scene.load` reads a
 * compiled model by its address, and a model compiled in the page (`prepareInBrowser`) comes back
 * as files. A page's doing, never a chart's — it stands between the page and its reads (`fetch`) —:
 * the page of a chart hands it to the chart beside the engine's families (`ChartEngine.serveFiles`,
 * `charts/chart.ts`). Every read under a served address is answered from its folder — the whole
 * file even where a range of it is asked, which the engine reads as a server that serves no ranges;
 * a file the folder lacks, by a 404 —, and every other read goes on to the `fetch` that stood
 * before.
 */

/** The content type a served file is answered with, by its extension. */
const TYPES: Readonly<Record<string, string>> = {
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

/** The folders served, by the address each is answered under. */
const served = new Map<string, ReadonlyMap<string, Uint8Array>>()
/** The `fetch` that stood before the first folder was served: every other read is its own. */
let before: typeof fetch | null = null

/** The answer to a read of `url` under `base`, from `folder`, the one served there. */
function answered(base: string, folder: ReadonlyMap<string, Uint8Array>, url: string) {
  const path = decodeURIComponent(url.slice(base.length).split(/[?#]/)[0]!)
  const bytes = folder.get(path)
  if (!bytes) return new Response(null, { status: 404 })
  const type = TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()]
  return new Response(bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      'content-type': type ?? 'application/octet-stream',
      'content-length': String(bytes.length),
    },
  })
}

/** Stands between the page and its reads, once: a read under a served address is answered from
 *  its folder, any other goes on. */
function stand() {
  if (before) return
  const passOn = (before = globalThis.fetch.bind(globalThis))
  globalThis.fetch = (input, init) => {
    const asked = input instanceof Request ? input.url : String(input)
    const url = new URL(asked, globalThis.location?.href).href
    for (const [base, folder] of served)
      if (url.startsWith(base)) return Promise.resolve(answered(base, folder, url))
    return passOn(input, init)
  }
}

/** Serves `files`, each by its path in its folder, under an address of the page's own, handed
 *  back with its closing slash: the page at `page` (the one that runs, where left out). */
export function serveFiles(
  files: ReadonlyMap<string, Uint8Array>,
  page: string = globalThis.location.href,
) {
  stand()
  const base = new URL(`served-in-memory/${served.size + 1}/`, page).href
  served.set(base, files)
  return base
}
