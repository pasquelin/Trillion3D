// THE ENGINE'S PIPELINE LAYOUTS NO TEST BUILDS AT WEBGPU'S DEFAULTS. The kit's device at the default
// per-stage limits notes, where `TRILLION3D_GPU_SITES` names a directory, the engine's source lines on
// the way to every pipeline it is asked for (`tests/kit/gpuSites.ts`), one file a test process. This
// lists every creation site of the engine — a `createPipelineLayout(` call, a `pipelineLayoutOf(` call, a
// pipeline of `layout: 'auto'` — that no noted line names within `REACH` lines: the programs the GPU
// error guard (`tests/kit/gpuErrors.ts`) never sees, which a walk must build. A `pipelineLayoutOf(` site
// whose groups another site made first is listed too, its layout made once for both: it is read there.
//
//   TRILLION3D_GPU_SITES=<dir> pnpm test && node scripts/check/gpu-sites.ts <dir>
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { REPOSITORY_ROOT, filesUnder, posixPath } from '../git/repository-files.ts'

/** Where the engine's sources are, as the noted lines name them. */
const ENGINE = 'packages/sdk-browser/src'
/** A line of the engine a stack names: its path from the repository and its line. */
const ENGINE_FRAME = new RegExp(`${ENGINE}/[^\\s:()]+\\.ts:\\d+`, 'g')
/** How a creation site reads: a layout made, made by the engine's one maker, or derived. */
const SITE = /\bcreatePipelineLayout\(|\bpipelineLayoutOf\(|layout: 'auto'/
/** @internal How many lines a noted call may lie from its site: a pipeline's `layout: 'auto'` sits a few lines
 *  under the call that makes it. */
export const REACH = 4

/** @internal The engine's lines a stack names (`packages/sdk-browser/src/…ts:line`). */
export const engineFrames = (stack: string) => stack.match(ENGINE_FRAME) ?? []

/** @internal The creation sites of `sources` (each a path under the repository and its text), as `path:line`: no
 *  test, no fixture, and not the maker's own definition. */
export function creationSites(sources: readonly { path: string; text: string }[]) {
  return sources.flatMap(({ path, text }) =>
    /\.(?:test|fixture)\.ts$/.test(path)
      ? []
      : text
          .split('\n')
          .flatMap((line, at) =>
            SITE.test(line) && !/^\s*export (?:function|const)/.test(line)
              ? [`${path}:${at + 1}`]
              : [],
          ),
  )
}

/** @internal The sites of `sites` that no line of `noted` names within `REACH` lines. */
export function unbuiltSites(sites: readonly string[], noted: Iterable<string>) {
  const lines = new Map<string, number[]>()
  for (const frame of noted) {
    const at = frame.lastIndexOf(':'),
      path = frame.slice(0, at),
      line = Number(frame.slice(at + 1))
    const held = lines.get(path)
    if (held) held.push(line)
    else lines.set(path, [line])
  }
  return sites.filter((site) => {
    const at = site.lastIndexOf(':'),
      line = Number(site.slice(at + 1))
    return !(lines.get(site.slice(0, at)) ?? []).some((seen) => Math.abs(seen - line) <= REACH)
  })
}

if (import.meta.main) {
  const into = process.argv[2]
  if (!into)
    throw new Error('usage: node scripts/check/gpu-sites.ts <directory the run noted into>')
  const sources = filesUnder(join(REPOSITORY_ROOT, ENGINE))
    .filter((file) => file.endsWith('.ts'))
    .map((file) => ({
      path: posixPath(relative(REPOSITORY_ROOT, file)),
      text: readFileSync(file, 'utf8'),
    }))
  const noted = readdirSync(into).flatMap((name) =>
    readFileSync(join(into, name), 'utf8').split('\n'),
  )
  const sites = creationSites(sources)
  const unbuilt = unbuiltSites(sites, noted)
  console.log(
    `${sites.length - unbuilt.length} of ${sites.length} creation sites built at WebGPU's defaults; never built:`,
  )
  for (const site of unbuilt) console.log(`  ${site}`)
}
