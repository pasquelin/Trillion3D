// Which functions the main thread spends its time in: V8's sampling profiler over the measured
// frames (`node:inspector`), summed by function — its own time, and the time under it — and by the
// engine's area each lies in (`areaTimes`: physics, vehicles, marks, audio, the frame's steps…).
import { Session } from 'node:inspector/promises'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'

type CallFrame = { functionName: string; url: string; lineNumber: number }
type ProfileNode = { id: number; callFrame: CallFrame; children?: number[] }
/** V8's profile: the call tree, and which node each sample fell in, `timeDeltas` µs apart. */
export type CpuProfile = { nodes: ProfileNode[]; samples: number[]; timeDeltas: number[] }

/** One function's time over the profile, ms: its own (`selfMs`) and with what it called. */
export type FunctionTime = { name: string; where: string; selfMs: number; totalMs: number }

/** Where a call frame's function lies, relative to the repository, with its line. */
function where({ url, lineNumber }: CallFrame) {
  if (!url) return ''
  const path = url.startsWith('file:') ? relative(REPOSITORY_ROOT, fileURLToPath(url)) : url
  return `${path}:${lineNumber + 1}`
}

/** Sums `profile` by function: each sample's interval goes to its function's own time and, once
 *  per function, to every function above it (a recursion counts once). Sorted by own time. */
export function functionTimes(profile: CpuProfile): FunctionTime[] {
  const parent = new Map<number, number>()
  for (const node of profile.nodes)
    for (const child of node.children ?? []) parent.set(child, node.id)
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  const key = (frame: CallFrame) => `${frame.functionName || '(anonymous)'} ${where(frame)}`
  const times = new Map<string, FunctionTime>()
  const timeOf = (frame: CallFrame) => {
    const k = key(frame)
    let time = times.get(k)
    if (!time)
      times.set(
        k,
        (time = {
          name: frame.functionName || '(anonymous)',
          where: where(frame),
          selfMs: 0,
          totalMs: 0,
        }),
      )
    return time
  }
  profile.samples.forEach((id, i) => {
    const ms = (profile.timeDeltas[i + 1] ?? profile.timeDeltas[i] ?? 0) / 1000
    const seen = new Set<FunctionTime>()
    let at: number | undefined = id
    timeOf(nodes.get(id)!.callFrame).selfMs += ms
    while (at !== undefined) {
      const time = timeOf(nodes.get(at)!.callFrame)
      if (!seen.has(time)) {
        seen.add(time)
        time.totalMs += ms
      }
      at = parent.get(at)
    }
  })
  return [...times.values()].sort((a, b) => b.selfMs - a.selfMs)
}

/** Starts V8's profiler on this thread, sampling every `intervalUs`; the answer stops it and
 *  resolves to the profile. */
export async function startCpuProfile(intervalUs = 200) {
  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Profiler.setSamplingInterval', { interval: intervalUs })
  await session.post('Profiler.start')
  return async () => {
    const { profile } = (await session.post('Profiler.stop')) as unknown as { profile: CpuProfile }
    session.disconnect()
    return profile
  }
}

/** One area's own time over the profile, ms, and per image profiled. */
type AreaTime = { area: string; selfMs: number; perImageMs: number }

/**
 * The area a function's place (`where`, `functionTimes`) lies in: in an engine package, its first
 * two folders under `src/` — `modules/audio`, `modules/marks`, `physics/vehicles`, `frame/render` —,
 * the same area whichever package (`sdk-core`, `sdk-browser`) holds it, or the file's name for one
 * at `src/` itself; in a site's pages, `site/<folder>` (`site/chase`, `site/kit`); the bench's own
 * code, `bench`; Node's, `(node)`; WebAssembly, `(wasm)`; a place-less frame by its name — the
 * garbage collector, the idle time, the program. Anything else, `other`.
 */
export function areaOf(name: string, where: string) {
  const path = where.replace(/:\d+$/, '')
  if (!path) return name
  if (path.startsWith('node:')) return '(node)'
  if (path.startsWith('wasm:')) return '(wasm)'
  const inPackage = /(?:^|\/)packages\/[^/]+\/src\/(.+)$/.exec(path)?.[1]
  if (inPackage) {
    const folders = inPackage.split('/')
    const file = folders.pop()!
    return folders.slice(0, 2).join('/') || file.replace(/\.[^.]+$/, '')
  }
  const inSite = /(?:^|\/)site\/examples\/(.+)$/.exec(path)?.[1]
  if (inSite) return inSite.includes('/') ? `site/${inSite.split('/')[0]}` : 'site/page'
  if (/(?:^|\/)bench\//.test(path)) return 'bench'
  return 'other'
}

/** The functions' own times (`functionTimes`, all of them) summed by area (`areaOf`), each also
 *  per image over the `images` profiled; sorted by own time. */
export function areaTimes(functions: readonly FunctionTime[], images: number): AreaTime[] {
  const sums = new Map<string, number>()
  for (const { name, where, selfMs } of functions) {
    const area = areaOf(name, where)
    sums.set(area, (sums.get(area) ?? 0) + selfMs)
  }
  return [...sums]
    .map(([area, selfMs]) => ({ area, selfMs, perImageMs: images > 0 ? selfMs / images : 0 }))
    .sort((a, b) => b.selfMs - a.selfMs)
}
