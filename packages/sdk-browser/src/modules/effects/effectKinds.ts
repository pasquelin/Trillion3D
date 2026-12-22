import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { EffectKind, EffectPass } from '../../../../sdk-core/src/world/effect/chain.ts'
import { EFFECT_KINDS, KIND_RULES } from './kindRules.ts'
import { countKinds } from './targets.ts'
import type { Kinds } from './webgpuKinds.ts'
import { createWebgpuBloom } from './webgpuBloom.ts'
import { createWebgpuDepthOfField } from './webgpuDepthOfField.ts'
import { createWebgpuMotionBlur } from './webgpuMotionBlur.ts'
import { createWebgpuOutline } from './webgpuOutline.ts'
import { track, trackSwapped } from '../../lighting/deferred/compileLedger.ts'

/** @internal Each kind's WebGPU implementation: the one place a new built-in or a custom pass plugs
 *  in its code (its stage, bytes and settings are in `KIND_RULES`, which the frame's entry reads
 *  before it arrives). Read here by the loads; exported for encodeEffects.test.ts, through the kit. */
export const WEBGPU_KINDS: {
  [K in EffectKind]: {
    create: (device: GPUDevice, fail: (error: unknown) => void) => Promise<Kinds[K]>
  }
} = {
  depthOfField: { create: createWebgpuDepthOfField },
  motionBlur: { create: createWebgpuMotionBlur },
  bloom: { create: createWebgpuBloom },
  outline: { create: createWebgpuOutline },
}

/** The name each kind's arrival is tracked under on the compile ledger: made once, never at a frame. */
const KIND_LABELS = Object.fromEntries(
  EFFECT_KINDS.map((kind) => [kind, `effect kind ${kind}`]),
) as Record<EffectKind, string>

/** What `settled` answers while nothing compiles: shared, no promise is made for it. */
const SETTLED = Promise.resolve<unknown[]>([])

/** The number of each kind among the passes of one stage that draw (`KindSettings.drawn`: an idle
 *  pass counts for no kind, its code is not loaded until the first image it has something to draw)
 *  and the rank the next pass of each kind takes, rewritten by each image: an image allocates none. */
export function createStage() {
  return {
    counts: {} as Record<EffectKind, number>,
    nth: {} as Record<EffectKind, number>,
  }
}
export type Stage = ReturnType<typeof createStage>

/**
 * The kinds' implementations, made as the chain asks and compiled in the background: a kind's
 * programs are loaded at the first pass that needs it (`ready`), and until every kind of a stage's
 * passes is made the image is drawn without them (`loading`). `fail` is called when one cannot be
 * made, and the image stays without the chain.
 */
export function createKinds(device: GPUDevice, fail: (error: unknown) => void) {
  const loads = createKindLoads(device, fail)
  const { made, pending, flags, load, anyArriving, release } = loads
  return joined({
    made,
    /** True while programs compile, a kind's own after it was made included. */
    get loading() {
      return pending.size > 0 || anyArriving()
    },
    /** Resolves once every program in compilation has arrived or failed. */
    settled: () => {
      if (pending.size === 0 && !anyArriving()) return SETTLED
      return Promise.all([...pending.values(), ...EFFECT_KINDS.map((kind) => made[kind]?.arriving)])
    },
    /** Counts the passes of `passes` — the ones of `stage` that draw — by kind and resets their
     *  ranks; whether every kind they need is compiled, the compile of those that are not started. */
    ready(stage: Stage, passes: readonly EffectPass[]) {
      countKinds(passes, stage.counts)
      for (const kind of EFFECT_KINDS) stage.nth[kind] = 0
      let ready = !flags.failed
      for (const kind of EFFECT_KINDS)
        if (stage.counts[kind] && !made[kind]) {
          load(kind)
          ready = false
        }
      return ready
    },
    /** Loads the kinds of `passes` not made yet, no stage's count touched (`askKinds`). */
    ask: (passes: readonly EffectPass[], held: boolean) => askKinds(device, loads, passes, held),
    /** Whether the passes of `kind` draw on the image as it stands: the kind made, and every program
     *  its passes bound at their last image landed (`landed`), where they wait for any. */
    draws(kind: EffectKind) {
      const implementation = made[kind]
      return !!implementation && implementation.landed !== false
    },
    /** Bytes of what every kind made holds. */
    get bytes() {
      let bytes = 0
      for (const kind of EFFECT_KINDS) bytes += made[kind]?.bytes ?? 0
      return bytes
    },
    /** Lets go of the kinds `off`, each loaded again by its next pass (`createKindLoads`). */
    release,
    dispose() {
      flags.disposed = true
      for (const kind of EFFECT_KINDS) made[kind]?.dispose()
    },
  })
}

/** Loads the kinds of `passes` not made yet, no stage's count touched (`askEffectChain`);
 *  `held`, the frames of the device wait until each, its own programs too, arrived (`track`):
 *  what the first image binds, asked at prepare. A kind no image waits for (`KindRules.ahead`) is
 *  no held ask's: the ask that follows prepare's held ones starts it, on the ledger as a program
 *  swapped in (`trackSwapped`), so a page's read waits for it and no frame does (#1677). */
function askKinds(
  device: GPUDevice,
  { made, load, arrivalOf }: ReturnType<typeof createKindLoads>,
  passes: readonly EffectPass[],
  held: boolean,
) {
  for (const { kind } of passes) {
    const ahead = !!KIND_RULES[kind].ahead
    if (held && ahead) continue
    if (!made[kind]) load(kind)
    if (held) track(device, arrivalOf(kind), true, KIND_LABELS[kind])
    else if (ahead) trackSwapped(device, arrivalOf(kind), KIND_LABELS[kind])
  }
}

/** The kinds `createKinds` made and those it loads, and how a kind is loaded and let go:
 *  `flags.failed` once one could not be made, `flags.disposed` once the chain was disposed. */
function createKindLoads(device: GPUDevice, fail: (error: unknown) => void) {
  const made: Partial<Kinds> = {},
    pending = new Map<EffectKind, Promise<void>>(),
    // Each kind's arrival, made and its own programs landed, one promise a load: what a held ask tracks.
    arrivals: Partial<Record<EffectKind, Promise<unknown>>> = {},
    // How many times each kind was let go (`release`): a load started before the last one is stale.
    releases: Partial<Record<EffectKind, number>> = {},
    flags = { failed: false, disposed: false }
  const load = <K extends EffectKind>(kind: K) => {
    if (flags.failed || pending.has(kind)) return
    const at = releases[kind]
    const stale = () => flags.disposed || releases[kind] !== at
    const loaded = WEBGPU_KINDS[kind].create(device, fail).then(
      (implementation) => {
        // Arrived after the chain was disposed (a closed session, a lost device) or its kind let go
        // (`release`): freed, unsaid.
        if (stale()) return implementation.dispose()
        made[kind] = implementation
        pending.delete(kind)
      },
      (error) => {
        if (stale()) return
        flags.failed = true
        pending.delete(kind)
        fail(error)
      },
    )
    pending.set(kind, loaded)
  }
  /** The arrival of `kind` — made, then its own programs —, none once both landed. */
  const arrivalOf = (kind: EffectKind) => {
    const loading = pending.get(kind)
    return loading
      ? (arrivals[kind] ??= loading.then(() => made[kind]?.arriving))
      : made[kind]?.arriving
  }
  const anyArriving = () => {
    for (const kind of EFFECT_KINDS) if (made[kind]?.arriving) return true
    return false
  }
  /** Lets go of each kind of `off`: what it made disposed — its resources, programs and history —,
   *  its load forgotten, what that load brings freed on arrival; whether one held or loaded any. */
  const release = (off: readonly EffectKind[]) => {
    let held = false
    for (const kind of off) {
      held ||= !!made[kind] || pending.has(kind)
      made[kind]?.dispose()
      delete made[kind]
      pending.delete(kind)
      delete arrivals[kind]
      releases[kind] = (releases[kind] ?? 0) + 1
    }
    return held
  }
  return { made, pending, flags, load, arrivalOf, anyArriving, release }
}

/** The kinds' implementations (`createKinds`). */
export type MadeKinds = ReturnType<typeof createKinds>
