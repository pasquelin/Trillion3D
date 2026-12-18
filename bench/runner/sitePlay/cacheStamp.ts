// The stamp a play's compiled cache is served again by (`caches.ts`): the scene's recipe, the
// compiler's hash, the arguments the site's `compileFullCache` gives the compiler (read from
// programs of the play's own put in its place, every job in one process of its own:
// `compileJob.ts`), the hash of the modules that make them, and the scene's sources' files. A
// stamp that differs compiles the cache again.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  type Stats,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { REFUSED, type SiteScene } from './pageScenes.ts'

/** The site's maker of the compiler's arguments. */
const SITE_COMPILER = 'scripts/native-compiler.ts'
/** What a site's module names a file of the engine it is read on by (`engineImport`). */
const ENGINE_IMPORT = '#engine/'
/** The compile a process of its own runs (`compileJob.ts`). */
const COMPILE_JOB = join(import.meta.dirname, 'compileJob.ts')

/** What a stamp holds of the file at `path`: its path, size and time (`stat`). */
export const fileLine = (path: string, stat: Stats) => `${path} ${stat.size} ${stat.mtimeMs}`

/** Every file under `dir`, by its path from there, with its size and time: what a stamp holds of
 *  a scene's sources. Hidden files are left out, as the site's stamp leaves them. */
export function filesOf(dir: string) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter((path) => !path.split('/').some((part) => part.startsWith('.')))
    .sort()
    .flatMap((path) => {
      const stat = statSync(join(dir, path))
      return stat.isFile() ? [fileLine(path, stat)] : []
    })
}

/** What a module imports from a file of its own: a static import, an export from, a dynamic one. */
const IMPORTS = /\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g

/**
 * The hash of the modules that make the compiler's arguments: the site's `SITE_COMPILER` and every
 * module of the site or of the engine `engine` it imports, through them (`#engine/…` read in the
 * engine, as `readSiteOnEngine` reads it). Packages and Node's own are left out. Each module is
 * named by its path from the root it is read in (`site:…`, `engine:…`), never where that root lies:
 * an engine played from a commit is laid out in a new folder at every play, and two worktrees of
 * the same compiler share its caches.
 */
export function makersHash(site: string, engine: string) {
  const digest = createHash('sha256')
  const seen = new Set<string>()
  const read = (file: string, root: { name: string; dir: string }) => {
    if (seen.has(file) || !existsSync(file)) return
    seen.add(file)
    const text = readFileSync(file, 'utf8')
    digest
      .update(`${root.name}:${relative(root.dir, file)}`)
      .update(Buffer.of(0))
      .update(text)
      .update(Buffer.of(0))
    for (const [, specifier] of text.matchAll(IMPORTS))
      if (specifier!.startsWith(ENGINE_IMPORT))
        read(join(engine, specifier!.slice(ENGINE_IMPORT.length)), { name: 'engine', dir: engine })
      else if (specifier!.startsWith('.')) read(resolve(dirname(file), specifier!), root)
  }
  read(join(site, SITE_COMPILER), { name: 'site', dir: site })
  return digest.digest('hex')
}

/** What compiles one cache: the options the site's `compileFullCache` is given. */
export type CompileJob = Record<string, unknown>

/** Runs the compile `jobs` (one, or several in turn) of the site `site` read on `engine` in a
 *  process of their own (`compileJob.ts`), with `stdio`, through `wrap` (the command before it,
 *  none by default). */
export function runJob(
  { site, engine }: { site: string; engine: string },
  jobs: CompileJob | readonly CompileJob[],
  stdio: 'inherit' | 'pipe',
  wrap: readonly string[] = [],
) {
  const args = [
    ...wrap,
    process.execPath,
    COMPILE_JOB,
    REFUSED,
    site,
    engine,
    SITE_COMPILER,
    JSON.stringify(jobs),
  ]
  const run = spawnSync(args[0]!, args.slice(1), { stdio, encoding: 'utf8' })
  if (run.error) throw run.error
  const what = [jobs]
    .flat()
    .map((job) => `${String(job.cache)} in ${String(job.cwd)}`)
    .join(', ')
  if (run.status !== 0)
    throw new Error(
      `${REFUSED}: the compile of ${what} failed ` +
        `(status ${run.status}, signal ${run.signal})${run.stderr ? `: ${run.stderr.trim()}` : ''}`,
    )
}

/**
 * The arguments the site's `compileFullCache` gives the compiler for each of `jobs`, as it would
 * give them: read from programs of the play's own put in the compiler's place, which write them
 * and do nothing else, the site's modules read afresh — every job in one process (`runJob`), not
 * one per scene.
 */
export function compilerArguments(
  where: { site: string; engine: string },
  jobs: readonly CompileJob[],
) {
  const dir = mkdtempSync(join(tmpdir(), 'site-play-arguments-'))
  try {
    const recorded = jobs.map((job, index) => {
      const out = join(dir, `arguments-${index}`)
      const recorder = join(dir, `record-${index}`)
      writeFileSync(recorder, `#!/bin/sh\nprintf '%s\\0' "$@" > '${out}'\n`)
      chmodSync(recorder, 0o755)
      return { out, job: { ...job, executable: recorder, stdio: 'ignore' } }
    })
    runJob(
      where,
      recorded.map(({ job }) => job),
      'pipe',
    )
    return recorded.map(({ out }) => readFileSync(out, 'utf8').split('\0').slice(0, -1))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The stamp of `scene`'s cache compiled by `compiler` from `sources` (`filesOf`'s lines): its
 *  recipe (the output's own options left out), the compiler's hash, the arguments it is given
 *  (`compilerArguments`), the modules that make them (`makersHash`) and the sources' files. */
export const stampOf = (
  scene: SiteScene,
  compiler: { hash: string },
  { args, makers, sources }: { args: string[]; makers: string; sources: string[] },
) => {
  const { stdio: _, ...recipe } = scene
  return JSON.stringify({ recipe, compiler: compiler.hash, args, makers, sources })
}
