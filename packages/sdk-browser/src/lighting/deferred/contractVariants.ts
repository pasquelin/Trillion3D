import { createLitProgram, type LitProgram } from './litProgram.ts'
import type { DeferredBindings } from './program.ts'
import { cutsIn, keyOf, servingOf, twinOf, variantLabel, type ContractKey } from './contractCuts.ts'

/** A lit program: compiled, compiling or failed, and whether a frame asked for it. */
type Variant<P> = {
  program?: P
  pending?: Promise<unknown>
  /** What its build told of it before it compiled (`build`'s `open`): the per-light passes of a lit program, whose pipelines a
   *  frame's entry swaps in beside the program's compile, never after it (#1677). */
  early?: Partial<P>
  asked?: boolean
  failed?: boolean
  /** Its name as its table compiles it (`LitVariantsOptions.labelOf`), from its first compile: what
   *  a trace of a frame held on it says (`awaiting`). */
  label?: string
}

/** Who hears of a pass's lit programs: a frame waiting for one that lands (`onReady`), a failed
 *  compile (`onFailure`), a program released (`dispose`). */
type LitVariantsOptions<P> = {
  /** Whether a special program's twin compiles beside it (`true`, the default), or only when a
   *  frame needs a stand-in (`false`). */
  twins?: boolean
  onReady?: () => void
  onFailure?: (error: unknown) => void
  dispose?: (program: P) => void
  /** The name of the program of this bounce and key (`Variant.label`), made once at its compile. */
  labelOf?: (bounce: boolean, key: ContractKey) => string
}

/**
 * The lit programs of one pass, each compiled the first time a frame asks for it: with or without
 * bounce, wide or narrow (#849), with or without shadow code (#1249), with the shadow read of a
 * sun, of a local light, or of both, with or without rectangle
 * code (#1369). A narrow program reads at most `TILE_LIGHTS` lights, so it stands in for no wide
 * one; an unshadowed one reads no shadow, so it stands in for no scene that holds one; a rectless
 * one shades no rectangle, so it stands in for no scene that holds one; a wide program with shadow
 * and rectangle code serves any scene. While the asked one compiles, the frame is lit by the best
 * one ready — the same one without bounce, then with rectangle code, then with shadow code, then
 * with both, then a wide one —, else by none.
 *
 * A narrow, unshadowed or rectless program's twin — wide, with shadow and rectangle code, and the
 * lobe and contact shadow code only where the program has them (`twinOf`) — compiles beside it, from the same frame: a
 * scene that passes `TILE_LIGHTS` lights, or whose light takes a shadow or is a rectangle, finds
 * its program ready as soon as a single program would have been, and never falls back to the
 * unlit view where one program would not. A scene whose surfaces carry no lobe never compiles the
 * lobe code: a lobe that appears later waits off the image for its program (`landing`), and a row
 * that wears one all the same holds the frames, never lit by a lobeless one (`askLobedPrograms`). No frame waits for that twin (`settle`) nor is
 * redrawn at its arrival (`onReady`) until one asks for it. A failed compile is said (`onFailure`) once, never retried; a failed twin stands in
 * for by the program with every code path, compiled then.
 *
 * `build` compiles one: the opaque lit passes' (`createContractVariants`), and the transparent
 * pass's (`../../blend/pipelines.ts`), which light with
 * the same light loop (`declaredLightWgsl`) and are keyed on the same lights (`contractKey`).
 */
export function createLitVariants<P>(build: LitBuild<P>, options: LitVariantsOptions<P> = {}) {
  const table = new LitVariantTable(build, options)
  return {
    /** How many program slots the pass made, each at its first ask: a handful, never the table of
     *  every set of cuts. @internal Read by contractVariants.test.ts. */
    get slots() {
      return table.variants.size
    },
    /** The program to light this frame with, compiling the asked one; `undefined` if none is ready.
     *  `narrow` is the lists' width, which `key`'s own is not read for. */
    pick(bounce: boolean, narrow: boolean, set: number, onFailure?: (error: unknown) => void) {
      table.ask(bounce, narrow, set, onFailure)
      return table.lending(bounce, narrow, set)
    },
    /** The program a frame that asks for this one would be lent, none if none is ready: a pure read, it asks and compiles nothing (`pick` does). */
    lent(bounce: boolean, narrow: boolean, set: number) {
      return table.lending(bounce, narrow, set)
    },
    /** The slot of this program as it stands (compiled, compiling, failed), a pure read: it asks and compiles nothing (`exact` does), and a failed one is not replaced by its stand-in. */
    slot(bounce: boolean, narrow: boolean, set: number) {
      return table.variant(narrow, set, bounce)
    },
    /** The program of this set once compiled — its stand-in's if it failed —, asked now. */
    async ready(bounce: boolean, narrow: boolean, set: number) {
      const variant = table.ask(bounce, narrow, set)
      await variant.pending
      return variant.program
    },
    /** Starts the program a first frame asks for and its wide twin, before any frame does,
     *  settled once both landed or failed: prepare compiles the lit program beside the others, and
     *  no first frame starts a compile (#1362); without `twins`, the first program alone. */
    precompile(bounce: boolean, key: ContractKey) {
      const set = cutsIn(key)
      table.compile(bounce, key.narrow, set)
      const started = [
        table.variant(key.narrow, set, bounce).pending,
        table.variant(false, twinOf(set), bounce).pending,
      ]
      return Promise.all(started).then(() => {})
    },
    /** The asked program itself, compiling it: its `program` once compiled (its stand-in's where it failed), its `pending` compile
     *  before; never the one lent in its place. */
    exact(bounce: boolean, narrow: boolean, set: number) {
      return table.ask(bounce, narrow, set)
    },
    /** The compile a frame asking for this program must wait for: none while a ready program
     *  lends itself; once it failed, its twin's; once both failed, none (the unlit view). */
    awaited(bounce: boolean, narrow: boolean, set: number) {
      return table.lending(bounce, narrow, set) ? undefined : table.ask(bounce, narrow, set).pending
    },
    /** Waits for the programs a frame asked for, never a twin compiling beside them. */
    settle() {
      return Promise.all([...table.asked].map((variant) => variant.pending)).then(() => {})
    },
    release() {
      for (const slot of table.variants.values())
        for (const variant of slot) if (variant.program) options.dispose?.(variant.program)
    },
  }
}

/** Compiles one program of a pass; `open`, told what of it is made before it compiles (`Variant.early`). */
type LitBuild<P> = (
  bounce: boolean,
  key: ContractKey,
  open: (early: Partial<P>) => void,
) => Promise<P>

/** A program's slot: `+narrow + 2 · cuts`. */
const slotOf = (narrow: boolean, set: number) => +narrow + 2 * set
/** The program that stands in for this one where it fails, and compiles beside it: its twin,
 *  else, for a twin, the one with every code path; none for that one. */
const standIn = (narrow: boolean, set: number) =>
  slotOf(narrow, set) !== slotOf(false, twinOf(set)) ? twinOf(set) : set ? 0 : undefined

/** The lit programs of one pass (`createLitVariants`), `variants[slotOf(narrow, cuts)][+bounce]`:
 *  each compiled once, a failed one replaced by its stand-in. */
class LitVariantTable<P> {
  /** By slot, each made at its first ask (#1677): of the `2 << CUTS.length` a pass could hold, a
   *  frame asks a handful, and a table made whole cost every build of the pass's programs. */
  readonly variants = new Map<number, Variant<P>[]>()
  /** The programs a frame asked for, a handful of a table of tens of thousands: what every frame
   *  waits on (`settle`), read without walking the table. */
  readonly asked = new Set<Variant<P>>()
  private readonly build: LitBuild<P>
  private readonly options: LitVariantsOptions<P>
  constructor(build: LitBuild<P>, options: LitVariantsOptions<P>) {
    this.build = build
    this.options = options
  }
  variant(narrow: boolean, set: number, bounce: boolean) {
    const at = slotOf(narrow, set)
    let slot = this.variants.get(at)
    if (!slot) this.variants.set(at, (slot = [{}, {}]))
    return slot[+bounce]
  }
  /** Compiles this program once, and a special one's twin beside it; a failure lets its stand-in
   *  light the frames that asked for it, whose arrival redraws them. */
  compile(bounce: boolean, narrow: boolean, set: number, onFailure = this.options.onFailure) {
    const variant = this.variant(narrow, set, bounce),
      twin = twinOf(set),
      special = slotOf(narrow, set) !== slotOf(false, twin)
    if (variant.program || variant.pending || variant.failed) return
    const key = keyOf(narrow, set)
    variant.label ??= this.options.labelOf?.(bounce, key)
    variant.pending = this.build(bounce, key, (early) => {
      variant.early = early
    }).then(
      (program) => {
        variant.program = program
        variant.pending = undefined
        variant.early = undefined
        if (variant.asked) this.options.onReady?.()
      },
      (error) => {
        variant.pending = undefined
        variant.early = undefined
        variant.failed = true
        const instead = standIn(narrow, set)
        if (variant.asked && instead !== undefined) this.ask(bounce, false, instead, onFailure)
        onFailure?.(error)
      },
    )
    if (special && this.options.twins !== false) this.compile(bounce, false, twin, onFailure)
  }
  /** The best program ready to light a frame that asks for this one, if any — the asked bounce
   *  first, else without —: each step serves more scenes than the one before, the last the one
   *  with every code path; for a narrow frame the narrow programs, then the wide ones, which walk
   *  the same lists over a light array of any length (the wide twin a narrow program compiles
   *  beside it lights a narrow scene whose light comes to take a shadow, never the unlit view).
   *  A program whose toon pipelines still compile is lent only where no other serves (`lights`). */
  lending(bounce: boolean, narrow: boolean, set: number) {
    const closest = this.lendingOf(bounce, narrow, set)
    if (!narrow || (closest && lights(closest))) return closest
    const wide = this.lendingOf(bounce, false, set)
    return closest && !(wide && lights(wide)) ? closest : wide
  }
  /** The best program of one width ready to serve a frame of cuts `set` (`lending`). */
  private lendingOf(bounce: boolean, narrow: boolean, set: number) {
    let closest: P | undefined
    for (const own of servingOf(set)) {
      const slot = this.variants.get(slotOf(narrow, own))
      const program = slot && (slot[+bounce].program ?? slot[0].program)
      if (program && lights(program)) return program
      closest ??= program
    }
    return closest
  }
  /** A frame asks for this program: it compiles, and its arrival redraws (`onReady`). A failed one
   *  asks for its stand-in in its place, which the frame then waits for. */
  ask(
    bounce: boolean,
    narrow: boolean,
    set: number,
    onFailure?: (error: unknown) => void,
  ): Variant<P> {
    const variant = this.variant(narrow, set, bounce),
      instead = standIn(narrow, set)
    variant.asked = true
    this.asked.add(variant)
    this.compile(bounce, narrow, set, onFailure)
    return variant.failed && instead !== undefined
      ? this.ask(bounce, false, instead, onFailure)
      : variant
  }
}

/** What the opaque lit passes' programs are told: a failed compile (`onFailure`). */
type ContractVariantOptions = {
  onFailure?: (error: unknown) => void
}
/** The lit programs: when `precompile`, the one a first frame asks for (`key`) compiles from the
 *  start beside the unlit one (#1362), without bounce: the bounce's are started once the programs the
 *  first image binds landed (`startBounceLitPrograms`, #1677); `onFailure` hears any contract compile that fails, precompiled or asked later. `fogSphere`, the
 *  project switch `fogSphereSupport`: whether the fog pass holds the fog spheres' code
 *  (it does unless false, `../fog/fogPass.ts`). */
export type LitPrograms = ContractVariantOptions & {
  precompile: boolean
  key: ContractKey
  /** The scene writes the toon data (`DirectLightResources.toonUnified`): the programs compiled from the start are the toon table's. */
  toon?: boolean
  fogSphere?: boolean
}
/** THE NAME of a lit program, as its table compiles it: with or without bounce, its key's cuts, the
 *  sky light's occlusion and the indirect body shadows where its table holds them.
 *  @internal */
export const litProgramLabel = (
  bounce: boolean,
  key: ContractKey,
  skyShadowing: boolean,
  capsule: boolean,
) =>
  `${bounce ? 'BOUNCE' : 'DIRECT'}${variantLabel(key)}${skyShadowing ? '_SKY_SHADOWING' : ''}${capsule ? '_CAPSULE' : ''}`

/** One table of lit programs, over whether its programs hold the sky light's occlusion and the indirect body shadows. */
function litTable(
  device: GPUDevice,
  bindings: DeferredBindings,
  { skyShadowing, capsule, toon }: { skyShadowing: boolean; capsule: boolean; toon: boolean },
  { onReady, onFailure }: { onReady?: () => void } & ContractVariantOptions,
  ready?: () => Promise<unknown>,
) {
  // The toon data is no cut: the table that holds it makes its programs write it.
  const ownKey = (cuts: ContractKey) => (toon ? { ...cuts, toonData: true } : cuts)
  const labelOf = (bounce: boolean, cuts: ContractKey) =>
    litProgramLabel(bounce, ownKey(cuts), skyShadowing, capsule)
  return createLitVariants<LitProgram>(
    async (bounce, cuts, open) => {
      const key = ownKey(cuts)
      const [program] = await Promise.all([
        createLitProgram(
          device,
          {
            bounce,
            key,
            skyShadowing,
            capsule,
            label: labelOf(bounce, cuts),
            opened: open,
          },
          bindings,
        ),
        ready?.(),
      ])
      return program
    },
    { onReady, onFailure, dispose: (program) => program.release(), labelOf },
  )
}

/** Whether a compiled program lights a frame at once: one that writes the toon data waits for its toon
 *  pipelines (`ToonProgram.toonReady`). */
const lights = (program: object) => (program as Partial<ToonProgram>).toonReady !== false

/** The lit programs of one table. */
type LitTable<P> = ReturnType<typeof createLitVariants<P>>

/** What a lit program lent by the toon tables carries (`litResolver`). */
type ToonProgram = {
  toonReady: boolean
  toonRefused: boolean
  askToon: () => void
  /** Settles once the program's toon pipelines, those not already refused, have each landed or been refused, asking no frame to wait (a retry that lands is heard by the device: `onRetryLanded`). */
  toonLanded?: () => Promise<unknown>
}

/** The toon tables' resolution (`litResolver`): `own`'s program, else `base`'s, lent once its toon
 *  pipelines are compiled, or the frame held on the first that can still light; none where neither
 *  can, the non-toon tables' then lent. `landed` hears a program passed over, watched once in
 *  `watched`; none where the resolution only reads. */
function resolveToon<P extends ToonProgram>(
  own: LitTable<P>,
  base: LitTable<P>,
  lend: (table: LitTable<P>) => P | undefined,
  slotOf: (table: LitTable<P>) => Variant<P>,
  awaitedOf: (table: LitTable<P>) => Variant<P>,
  landed: (() => void) | undefined,
  watched: WeakSet<P>,
) {
  const exact = slotOf(own)
  let pending: Promise<unknown> | undefined,
    awaiting: Variant<P> | undefined,
    asking: P | undefined,
    waiting = false
  for (let i = 0; i < (own === base ? 1 : 2); i++) {
    const table = i ? base : own,
      program = lend(table),
      compile = i ? slotOf(table) : exact
    if (program?.toonReady)
      return { program, exact, pending: undefined, asking: undefined, awaiting: undefined }
    if (landed && program?.toonLanded && !watched.has(program)) {
      watched.add(program)
      void program.toonLanded().then(landed)
    }
    // Waited for while its compile, or its pipelines' first compile, is in flight; given up on once refused.
    if (program ? program.toonRefused : compile.failed && !compile.program) continue
    asking ??= program
    if (pending === undefined) {
      const awaited = awaitedOf(table)
      pending = awaited.pending
      // The program named is the one whose compile is returned, never a table waited for by none.
      if (pending) awaiting = awaited
    }
    waiting = true
  }
  return waiting ? { program: undefined, exact, pending, asking, awaiting } : undefined
}

/**
 * @internal THE ONE RESOLVER of the lit program a frame asks for: `pick`, `awaited` and the asks of the per-light and bounce programs all read it, so that the frame is held for exactly
 * the program it will be lent. With `toon`, the toon table's program (that of the sky light's occlusion and the body shadows where one is ready, else the plain toon table's),
 * lent only once its toon diffuse pipelines are compiled (`toonReady`): none before, the frame held on those pipelines (`asking`: the program whose pipelines `pick` and `awaited` ask held,
 * `askToon`, the one the frame would be lent; a resolve that only warms a program holds nothing), never a program without the toon data that would show the per-light ramp and then switch. A toon table that can never light, or not yet — its compile failed, or the device refused a
 * toon pipeline, for good or to be tried again (`toonRefused`) — gives way to the non-toon tables', with no toon data: declared by the refusal, never unlit nor black; the toon program
 * takes over when it lands. Without toon, the table with the sky light's occlusion and the indirect body shadows asked where one is ready, else the plain one's; never a program that lacks
 * them while another has them. `exact` is the program of this set itself in the first table `pick` reads: what the image will bind once compiled, never the one lent while it compiles. `peek` is the same rule as a pure read, for a question of whether a program is lent.
 * `awaiting` is the program whose compile `pending` is, its name (`Variant.label`) what a trace of the held frame says.
 */
export function litResolver<P extends ToonProgram>(
  plain: LitTable<P>,
  tableFor: (skyShadowing: boolean, capsule: boolean, toon: boolean) => LitTable<P>,
  /** Heard when the toon pipelines of a program the resolve passed over (another toon program is lent meanwhile) have first landed or been refused: the view redraws with the program it prefers, as a view at rest asks nothing again. The watch is made once a program, and a pipeline refused later lands on a retry heard by the device (`onRetryLanded`, the one path of a retry): nothing is re-armed here. */
  landed?: () => void,
) {
  const watched = new WeakSet<P>()
  /** The one rule, read with `asks` (it asks the programs and starts their compile) or without (a pure read of what stands: `peek`). */
  const resolverOf =
    (asks: boolean) =>
    (
      bounce: boolean,
      narrow: boolean,
      set: number,
      onFailure?: (error: unknown) => void,
      skyShadowing = false,
      capsule = false,
      toon = false,
    ) => {
      const lend = (table: LitTable<P>) =>
          asks ? table.pick(bounce, narrow, set, onFailure) : table.lent(bounce, narrow, set),
        slotAt = (table: LitTable<P>, withBounce: boolean) =>
          asks ? table.exact(withBounce, narrow, set) : table.slot(withBounce, narrow, set),
        slotOf = (table: LitTable<P>) => slotAt(table, bounce),
        // What a frame that asks for this program waits for where none lends itself: always the program without bounce —
        // itself, or, asked with the bounce, the one without it, asked too —: no image waits for the bounce's, the first one
        // included (#1677), the one without lights the frame until it lands (`lending`).
        awaitedOf = (table: LitTable<P>) => slotAt(table, false)
      const sky = skyShadowing && !bounce
      if (toon) {
        const own = tableFor(sky, capsule, true),
          base = tableFor(false, false, true)
        const heard = asks ? landed : undefined
        const resolved = resolveToon(own, base, lend, slotOf, awaitedOf, heard, watched)
        if (resolved) return resolved
      }
      const table = sky || capsule ? tableFor(sky, capsule, false) : plain,
        own = table === plain ? undefined : lend(table),
        program = own ?? lend(plain),
        awaiting = program ? undefined : awaitedOf(plain)
      return {
        program,
        exact: slotOf(table),
        pending: awaiting?.pending,
        asking: undefined,
        awaiting,
      }
    }
  return Object.assign(resolverOf(true), {
    /** The same resolution as a pure read: it asks no program, starts no compile and marks nothing asked (a failed compile's stand-in is not asked either). For a read of whether the program is lent. */
    peek: resolverOf(false),
  })
}

type ContractTable = ReturnType<typeof litTable>

/** The tables of the lit programs a lighting makes (`litTable`), `tableOf` making one: the plain one
 *  at once, each other at its first ask; all settled and given back together. */
function litTables(
  tableOf: (skyShadowing: boolean, capsule: boolean, toon: boolean) => ContractTable,
) {
  const plain = tableOf(false, false, false)
  // The tables that hold the code of the sky light's occlusion, of the indirect body shadows and of the toon data, by which of the three they hold, each made at the first image that asks.
  const others = new Map<string, ContractTable>()
  const tableFor = (skyShadowing: boolean, capsule: boolean, toon: boolean) => {
    if (!skyShadowing && !capsule && !toon) return plain
    const key = `${skyShadowing}${capsule}${toon}`
    let table = others.get(key)
    if (!table) others.set(key, (table = tableOf(skyShadowing, capsule, toon)))
    return table
  }
  return {
    plain,
    tableFor,
    settle: () =>
      Promise.all([plain.settle(), ...[...others.values()].map((t) => t.settle())]).then(() => {}),
    release() {
      plain.release()
      for (const table of others.values()) table.release()
    },
  }
}

/**
 * The lighting passes' lit programs (`createLitVariants`): the sun's, the local lights' and the
 * indirect light's passes (`createLitProgram`) at each key. The program without bounce has a
 * second table, made at the first image that applies the sky light's field-sky occlusion (`pick`'s `skyShadowing`): the
 * programs there hold the code that reads it (`indirectPassWgsl`), and no program of the first table does. While one
 * of them compiles, the image is lit by the first table's, without the occlusion. `ready`, when
 * given, is awaited by every compile: what a lit image needs besides the passes, as its composition.
 */
export function createContractVariants(
  device: GPUDevice,
  bindings: DeferredBindings,
  onReady?: () => void,
  { onFailure }: ContractVariantOptions = {},
  ready?: () => Promise<unknown>,
) {
  const tableOf = (skyShadowing: boolean, capsule: boolean, toon: boolean) =>
    litTable(device, bindings, { skyShadowing, capsule, toon }, { onReady, onFailure }, ready)
  const { plain, tableFor, settle, release } = litTables(tableOf)
  const resolveLit = litResolver(plain, tableFor, onReady)
  /** The name of the program the last `awaited` returned the compile of (`awaitedLabel`). */
  let awaitedName: string | undefined
  return {
    ...plain,
    resolve: resolveLit,
    /** The resolution of `resolve` as a pure read (`litResolver`). */
    peek: resolveLit.peek,
    /** The program to light this frame with (`litResolver`). */
    pick(...key: Parameters<typeof resolveLit>) {
      const { program, asking } = resolveLit(...key)
      asking?.askToon()
      return program
    },
    /** The compile a frame asking for this program must wait for (`litResolver`). */
    awaited(...key: Parameters<typeof resolveLit>) {
      const { pending, asking, awaiting } = resolveLit(...key)
      asking?.askToon()
      awaitedName = pending ? awaiting?.label : undefined
      return pending
    },
    /** What is still in flight before a frame asking for this program is lent it, for a caller no
     *  frame waits on: started, never asked — `awaited` asks the toon pipelines, the frame held —;
     *  none once lent, or refused. */
    landing(...key: Parameters<typeof resolveLit>) {
      const { pending, asking } = resolveLit(...key)
      return pending ?? asking?.toonLanded?.()
    },
    /** The name of the program whose compile the last `awaited` returned (`Variant.label`), read of
     *  that one asking resolution — its stand-in's once the asked one failed —; none where it
     *  returned none. */
    awaitedLabel: () => awaitedName,
    /** Starts the first frame's program and its twin (`createLitVariants`), in the toon table where the scene is toon. */
    precompile(bounce: boolean, key: ContractKey, toon = false) {
      return tableFor(false, false, toon).precompile(bounce, key)
    },
    settle,
    release,
  }
}
