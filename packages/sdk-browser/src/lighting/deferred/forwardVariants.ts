import {
  FULL_CONTRACT,
  cutsIn,
  isTwin,
  twinOf,
  withoutContactSet,
  type ContractKey,
} from './contractCuts.ts'
import { createLitVariants, type LitPrograms } from './contractVariants.ts'
import { compiledOrSwapped, track, type LandingGate } from './compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** The name a forward pass's lit program is tracked under in the compile ledger. */
const LIT_LABEL = 'blend lit program'

/** What a forward pass is told of the lit programs (`LitPrograms`): the key a first frame asks for
 *  while `precompile`, and whom a failed compile is said to. */
export type ForwardLit = Pick<LitPrograms, 'precompile' | 'key' | 'onFailure'>

/** A lit program as a program swapped in (`compiledOrSwapped`, `swapped`): one object a program, so
 *  that its landing is followed once. */
export type SwappedProgram = {
  /** Whether a ready program serves its key: nothing to swap in. */
  readonly ready: boolean
  /** Whether its compile — its stand-in's once it failed — is in flight. */
  readonly pending: boolean
  /** The name its compile is tracked under while a page's read waits for it (`followLanding`). */
  readonly label: string
  /** Settles once that compile ended: resolved where a program then serves its key, rejected where
   *  none does (refused, its stand-in still to come): a refusal wakes nothing. */
  prepare(): Promise<unknown>
  /** Compiles it, the frames of the pass's device waiting for it: before the session's first image. */
  ask(): unknown
  /** Compiles it, no frame waiting: after the session's first image. */
  start(): unknown
}

/**
 * A forward pass's lit programs — the translucent layers' (`../../blend/pipelines.ts`) —,
 * which light with the opaque lit passes' loop
 * (`declaredLightingWgsl`) and so take its programs without shadow, rectangle or lobe code
 * (`createLitVariants`), never bounce or narrow lists, which they do not read: a first frame's
 * narrow key asks for the wide program. Prepare compiles the one a first frame asks for, and waits
 * for it; a frame picks on the opaque lit passes' key (`directLightResources`) and the pass's own
 * lobes (`lobed`, read off its items), lent a ready program that serves it alone — one that leaves
 * out no code the frame needs —, none while its own compiles (`pick`). The pass draws with that one,
 * else with the program it drew with last (`drawnWith`): what the frame needs and no ready program
 * serves — a shadowed lamp added, a rectangle, a lobe — is swapped in (`swapped`, asked on the key
 * the layers are drawn with, at the frame's entry by `askBlendReach` and at the draw by `drawnWith`
 * itself, one reading of the key, through `compiledOrSwapped` on `device`): held for before the
 * session's first image alone, started after it, no frame held, the layers lit meanwhile without the
 * code the new light needs, and the view drawn again once it lands. The first program's failure falls
 * to the twin, whose own is the pass's (thrown where nothing lights in its place); every other
 * refusal, a twin's once the pass is made included, is said once (`onFailure`), the program with
 * every code path lighting in its place, compiled then.
 */
export async function createForwardVariants<P>(
  build: (key: ContractKey) => Promise<P>,
  lit: ForwardLit | undefined,
  device?: GPUDevice,
) {
  let failure: unknown,
    prepared = false
  const variants = createLitVariants(
    (_bounce, key) =>
      build(key).catch((error: unknown) => {
        // While the pass is made, a twin's failure is the pass's own: thrown where nothing lights in its place, else said below. Once
        // made, every refusal is said here, a twin's (a key of every code path, a lamp's) as another's: none in silence.
        if (isTwin(key) && !prepared) failure = error
        else lit?.onFailure?.(error)
        throw error
      }),
    { twins: false },
  )
  const first = firstKey(lit)
  await variants.precompile(false, first)
  // The first program, else its twin when it failed: what the table then lends the first frame, of the type it lends every frame.
  const firstSet = cutsIn(first)
  if ((await variants.ready(false, false, firstSet)) === undefined)
    await variants.ready(false, false, twinOf(firstSet))
  const base = variants.lent(false, false, firstSet)
  if (!base) throw failure
  prepared = true
  // A twin refused while the pass was made, the program with every code path lighting in its place: said, as every refusal is.
  if (failure !== undefined) lit?.onFailure?.(failure)
  const pick = (key: Partial<ContractKey>, lobed: boolean) =>
    variants.pick(false, false, withoutContactSet(cutsIn(key, lobed)))
  const swapOf = swappedPrograms(variants, device)
  return {
    /** The program that lights a frame of the lights' key `key` whose items carry a lobe or not, asked
     *  now: the best ready one that serves it, none while its own compiles (`awaited`). */
    pick,
    /** The program a frame of `key` is drawn with, never none (`drawnPrograms`). */
    drawnWith: drawnPrograms(variants, base, swapOf, device),
    /** The program of `key` as a program swapped in (`compiledOrSwapped`), the same object at each
     *  frame of that key. */
    swapped: (key: Partial<ContractKey>, lobed: boolean) =>
      swapOf(withoutContactSet(cutsIn(key, lobed))),
    /** The program of `key` once compiled, asked now: none if it and its stand-in failed. */
    ready: (key: Partial<ContractKey>) =>
      variants.ready(false, false, withoutContactSet(cutsIn(key))),
    /** The compile a frame of `key` (`lobed`: its items carry a lobe, else the key's own) waits
     *  for while no ready program serves it, asked now; none once one does. */
    awaited: (key: Partial<ContractKey>, lobed = !key.lobeless) =>
      variants.awaited(false, false, withoutContactSet(cutsIn(key, lobed))),
    /** The program prepare compiled: what any frame of the pass can be lit by. */
    base,
  }
}

/** The program a forward pass draws a frame of `key` with, its items `lobed` or not, never none: the one its `variants` lend the frame,
 *  else the one the pass drew with last (`base` at first) — the layers lit without the code the new key adds —, the program of `key` then
 *  swapped in where `gate` hears its landing (`compiledOrSwapped`, the draw's), from one reading of the key. */
function drawnPrograms<P>(
  variants: ReturnType<typeof createLitVariants<P>>,
  base: NonNullable<P>,
  swapOf: (set: number) => SwappedProgram,
  device?: GPUDevice,
) {
  let drawn = base
  return (key: Partial<ContractKey>, lobed: boolean, gate?: LandingGate) => {
    const set = withoutContactSet(cutsIn(key, lobed))
    const picked = variants.pick(false, false, set)
    if (picked) return (drawn = picked)
    if (gate && device) compiledOrSwapped(device, swapOf(set), gate, CAUSE.blendPipelines)
    return drawn
  }
}

/** The key a forward pass's first frame asks for: never narrow, and contactless — the contact shadow cut is the scene's
 *  (`TranslucentScene`), every key here says it (`withoutContactSet`). */
const firstKey = (lit: ForwardLit | undefined) => ({
  ...(lit?.precompile ? lit.key : FULL_CONTRACT),
  narrow: false,
  lobeless: !!lit?.key.lobeless,
  contactless: true,
})

/** The program of a set of cuts of a forward pass's lit programs `variants` as a program swapped in, one object a set (`swapped`):
 *  ready once a ready program serves it (`lent`); it compiles its own, a failed one its stand-in (`exact`), the frames of `device`
 *  waiting for it when asked (`ask`). */
function swappedPrograms<P>(variants: ReturnType<typeof createLitVariants<P>>, device?: GPUDevice) {
  const swaps = new Map<number, SwappedProgram>()
  return (set: number) => {
    let swap = swaps.get(set)
    if (swap) return swap
    const compiling = () => {
      const own = variants.slot(false, false, set)
      return (own.failed ? variants.exact(false, false, set) : own).pending
    }
    swap = {
      get ready() {
        return !!variants.lent(false, false, set)
      },
      get pending() {
        return !!compiling()
      },
      label: LIT_LABEL,
      prepare: async () => {
        await compiling()
        if (!variants.lent(false, false, set)) throw new Error('LIT_PROGRAM_REFUSED')
      },
      ask: () =>
        device && track(device, variants.exact(false, false, set).pending, true, LIT_LABEL),
      start: () => variants.exact(false, false, set),
    }
    swaps.set(set, swap)
    return swap
  }
}
