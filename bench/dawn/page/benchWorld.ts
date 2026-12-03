// The world a page makes in the bench (`page.ts`, its `../runtime/engine.js` `createWorld`): the
// engine's own, made with the page's options and what a run sets over them — the quality a browser
// ran at (`pageQuality.ts`), the settings groups `BENCH_WORLD` names, the reference mode
// `BENCH_REFERENCE` asks —, all in place before the page's script goes on past `createWorld`, as a
// browser's benchmark result is: what the page sets afterwards holds.
import { keepPageSettings, qualityOptions } from './pageQuality.ts'

/** The engine's `createWorld`, as the bench hands it the page's arguments. */
type MakeWorld = (target: unknown, options: Record<string, unknown>, ...rest: unknown[]) => object

/** The world `make` builds of the page's `args`, with what `env` sets over the page's options. */
export function benchWorld(make: MakeWorld, args: readonly unknown[], env: NodeJS.ProcessEnv) {
  // Settings a session reads once when it opens (BENCH_WORLD, a JSON of groups): the options the
  // world is made with, flat as its options are, over the page's own; a setter after creation
  // reaches only the next opening.
  const groups = JSON.parse(env.BENCH_WORLD ?? '{}') as Record<string, unknown>
  const [target, options = {}, ...rest] = args as [unknown, Record<string, unknown>?, ...unknown[]]
  // The reference mode a truth run asks (BENCH_REFERENCE, the options of the reference mode), over
  // the page's own.
  const reference = env.BENCH_REFERENCE ? { reference: JSON.parse(env.BENCH_REFERENCE) } : {}
  // The engine's deterministic mode a run asks (BENCH_FIXED_STEP_MS, the bench's step): the world
  // lives that step a frame, and what it waits on and draws by its own clock reads its frames,
  // never the wall clock (`WorldOptions.fixedTimeStep`); a page's own step holds over it.
  const fixed = env.BENCH_FIXED_STEP_MS ? { fixedTimeStep: Number(env.BENCH_FIXED_STEP_MS) } : {}
  // No person waits on the bench's canvas, which a document of its own holds under Node: the
  // engine's loading indicator is off (`WorldOptions.loadingIndicator`), its state kept all the same.
  const asked = Object.assign(
    {},
    fixed,
    qualityOptions(options, env),
    ...Object.values(groups),
    reference,
    { loadingIndicator: false },
  )
  const world = make(target, asked, ...rest) as Record<string, unknown>
  // The page's own settings of a group set over the preset hold over its level, as in a browser.
  keepPageSettings(world, options, env)
  for (const group of Object.keys(groups)) {
    // An unknown group would be a plain property that changes nothing.
    if (!(group in world)) throw new Error(`BENCH_WORLD: the world has no setting group ${group}`)
    // And through its setter: an option the creation does not take flat reaches the session this way.
    world[group] = groups[group]
  }
  return world
}
