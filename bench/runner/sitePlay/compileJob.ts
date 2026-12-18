// `node compileJob.ts <code> <site> <engine> <module> <job>` runs compiles of a play's caches
// (`caches.ts`) in a process of their own: the `compileFullCache` of the site's `module`, read on the
// engine played (`readSiteOnEngine`, refused under `code`), given the JSON `job` — one, or an array
// of them run in turn. A process of its
// own reads the site's modules as they are now, never as a play already imported them, and is the
// only one a heavy step lowers (`heavy-lock.ts`): the play keeps its priority for the frames it
// measures.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readSiteOnEngine } from '../../dawn/page/sitePage.ts'

const [code, site, engine, module, job] = process.argv.slice(2)
if (!code || !site || !engine || !module || !job)
  throw new Error('Usage: node compileJob.ts <code> <site> <engine> <module> <job>')
readSiteOnEngine(site, engine, code)
const { compileFullCache } = (await import(pathToFileURL(join(site, module)).href)) as {
  compileFullCache: (job: Record<string, unknown>) => void
}
for (const one of [JSON.parse(job) as Record<string, unknown> | Record<string, unknown>[]].flat())
  compileFullCache(one)
