import {
  madeForPrograms,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { hasSubgroups, hasSubgroupsOf, uniformSubgroupLanes } from '../../../gpu/core/subgroups.ts'
import {
  MARCH_VIRTUAL_LANES,
  type MarchLanes,
} from '../../../visibility/hiz/gpu/screenMarchLanes.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { hasFloat32Filterable } from '../../../gpu/core/float32Filterable.ts'
import { groupWidth } from '../../../gpu/dispatch/grid.ts'
import { track } from '../../../lighting/deferred/compileLedger.ts'
import type { MeshStageKernel } from '../../../lighting/bounce/screen/meshStage.ts'
import type { ViewProbeHearers, ViewProbeStore } from '../../../lighting/bounce/screen/store.ts'
import { meshStageKernel } from './meshStageKernel.ts'
import { startedScreenStage, type ViewProbeStage, type StartedScreenStage } from './stage.ts'
import {
  compileViewProbeKernels,
  convertWorkgroupBytes,
  kernelShapeOf,
  mipLevelOf,
  occlusionSource,
  raysKey,
  variantKey,
  viewProbeSources,
  shapeKey,
  type Kernel,
  type KernelShape,
  type KernelSource,
  type ViewProbeKernels,
  type TracedSceneKernel,
  tracedSceneKernel,
} from './kernels.ts'

/** The subgroup sizes the conversion's projection is summed by, where every subgroup of the device holds as many lanes (`viewProbeFilteringWaveOps`). */
const WAVE_LANES = [32, 64] as const

/** How the screen trace counts the lanes still marching (`screenMarchLanes.ts`) for a shape on `device`: not at all where the shape asks no minimum occupancy; by the
 *  subgroups where every one holds 32 lanes; else by the workgroup's memory, over virtual subgroups of 32, which a group of rays of fewer or of a number not a multiple of 32 has none of
 *  (the tracing at 4 rays a side): no minimum then. */
const marchOf = (device: GPUDevice, shape: KernelShape): MarchLanes => {
  if (!shape.occupancy || !shape.hierarchical) return 'none'
  if (hasSubgroupsOf(device, MARCH_VIRTUAL_LANES)) return 'native'
  return (shape.side * shape.side) % MARCH_VIRTUAL_LANES === 0 ? 'polyfill' : 'none'
}

/** The lanes of the subgroups the conversion sums its projection by on `device`: none where the shape does not ask it, where the device has no subgroups of 32 or 64 lanes, or where
 *  the sums' partial sums would take its workgroup memory past what the device grants (the serial sums then). */
const waveLanesOf = (device: GPUDevice, shape: KernelShape) => {
  const lanes = shape.waveOps ? (uniformSubgroupLanes(device, WAVE_LANES) ?? 0) : 0
  const fits =
    convertWorkgroupBytes(shape.gather, shape.extraAo, lanes) <=
    device.limits.maxComputeWorkgroupStorageSize
  return fits ? lanes : 0
}

/** A kernel in the making or made: `kernel` once the device has handed its pipelines back. */
interface KernelEntry {
  kernel?: Kernel<string>
}

/** A kernel of a set, by its name, its source and the key it is kept by (`name|source key`). */
interface SetPart {
  readonly name: string
  readonly source: KernelSource<string>
  readonly key: string
}

/** What a settings object asks of the kernels, once: their shape and the key two shapes that agree share a set by. */
interface ShapeOf {
  shape: KernelShape
  key: string
  /** The key two shapes that cast the scene stage through the scene's triangles with the same rays a side, samples of a tile and fog on the rays share a kernel by. */
  tracedKey: string
  /** The kernels of its set, their sources written once and kept until the set is made. */
  parts?: readonly SetPart[]
  /** The near occlusion's kernel alone (`occlusionFor`), its source written once. */
  occlusion?: SetPart
  /** The same shape for a probe cache stored in another format, and for a view of several closures, by the format (`ViewProbeKernelStore.kernelsFor`). */
  byLight?: Map<LightAtlasFormat, ShapeOf>
  byLightOverflow?: Map<LightAtlasFormat, ShapeOf>
  /** The keys of its scene stages' kernels by the cache's format (`tracedKeyOf`, `meshKeyOf`), and of the stages a pass adds by the format and the stage's key (`stageFor`), written once. */
  tracedKeys?: Map<LightAtlasFormat, string>
  meshKeys?: Map<LightAtlasFormat, string>
  stageKeys?: Map<LightAtlasFormat, Map<string, string>>
}

/** The view probes' kernels a store keeps for the device that owns it (`ViewProbeStore.kernels`),
 *  each compiled once for what its code depends on, off the frame, the image drawn without the
 *  probes while they compile. */
export interface ViewProbeKernelStore {
  /** The kernels `settings` need on `device`, asked of it off the frame, for a probe cache whose final maps are stored in the format `light`, with those of the overflow tiles where the view holds several
   *  closures a pixel (`overflow`): none while any is compiling or refused. */
  kernelsFor(
    device: GPUDevice,
    settings: ViewProbeSettings,
    light: LightAtlasFormat,
    overflow?: boolean,
  ): ViewProbeKernels | undefined
  /** The kernel that casts the scene stage of `settings` through the scene's triangles on `device`, compiled off the frame on the first ask and read once `ready`, as the mask hold takes it
   *  (`maskHold.use`): the one function for the device, the settings' shape and the light, not one an image. */
  tracedMakerFor(
    device: GPUDevice,
    settings: ViewProbeSettings,
    light: LightAtlasFormat,
  ): (programs: SceneMaskPrograms) => TracedSceneKernel
  /** What tells apart the kernels `tracedMakerFor` makes for `settings` and `light`, whatever the programs. */
  tracedKeyOf(settings: ViewProbeSettings, light: LightAtlasFormat): string
  /** The kernel of the meshes' fields stage (`traceMeshes`) for the rays of `settings` on `device`, compiled off the frame on the first ask: read once `ready`. */
  meshesFor(
    device: GPUDevice,
    settings: ViewProbeSettings,
    kernels: ViewProbeKernels,
  ): MeshStageKernel
  /** The kernel of a stage a pass of the frame adds to the probes' pass (`ViewProbeStage`) for the probes of `settings`, compiled off the frame on the first ask: read once `ready`. */
  stageFor(
    device: GPUDevice,
    settings: ViewProbeSettings,
    kernels: ViewProbeKernels,
    stage: ViewProbeStage,
  ): StartedScreenStage
  /** The kernel of the near occlusion alone for the probes of `settings` on `device`, compiled off the frame on the first ask (the diffuse grid's pass: none of the probes' other kernels is
   *  made for it): none while it compiles or if the device refused it. */
  occlusionFor(device: GPUDevice, settings: ViewProbeSettings): Kernel<'occlusion'> | undefined
  /** Forgets every kernel and the device that owned them (`ViewProbeStore.dispose`). */
  dispose(): void
}

/** The asks of the store a kernel not asked within is let go, at the next kernel made (`KernelCaches.sweep`): a few images of every view. */
const KEEP_ASKS = 64

/**
 * The kernels the store keeps, each by its key, and when each key was last asked, counted in the store's asks (`ask`, the probes' and the
 * occlusion's at each image): a kernel made for a shape — a settings combination tried in the editor or the debug panel — not asked for
 * `KEEP_ASKS` asks is let go when the next one is made (`sweep`), so only the kernels of the shapes in use stay; the shapes several views
 * or passes ask by turns are all asked within it and stay.
 */
function createKernelCaches() {
  const last = new Map<string, number>()
  const caches = {
    kernels: new Map<string, KernelEntry>(),
    sets: new Map<string, ViewProbeKernels>(),
    /** The kernels each set is made of, by the set's key: asked with it, so a kernel another shape shares stays while the set is in use. */
    setParts: new Map<string, readonly SetPart[]>(),
    /** The kernels that cast the scene stage through the scene's triangles, made for the device when a scene asks for them, by the rays a side of a probe, the samples of a tile and the fog on the rays
     *  they are made for: an option that does not change them leaves them be. */
    traced: new Map<string, WeakMap<SceneMaskPrograms, TracedSceneKernel>>(),
    /** The makers of the kernels above (`tracedMakerFor`), by the same key. */
    tracedMakers: new Map<string, (programs: SceneMaskPrograms) => TracedSceneKernel>(),
    /** The kernels of the stages a pass of the frame adds, by the probes' shape and the stage's key. */
    stages: new Map<string, StartedScreenStage>(),
    /** The kernels of the meshes' fields stage, by the rays they are made for. */
    meshStages: new Map<string, MeshStageKernel>(),
    /** The asks of the store so far. */
    asks: 0,
    /** One more ask of the store. */
    ask() {
      caches.asks++
    },
    /** The key `key` asked now. */
    used(key: string) {
      last.set(key, caches.asks)
    },
    /** The set of key `key` asked now, with the kernels it is made of. */
    usedSet(key: string) {
      last.set(key, caches.asks)
      const parts = caches.setParts.get(key)
      if (parts) for (let at = 0; at < parts.length; at++) last.set(parts[at]!.key, caches.asks)
    },
    /** Lets go of the kernels not asked within the last `KEEP_ASKS` asks: run as a kernel is made. */
    sweep() {
      for (const [key, asked] of last) {
        if (caches.asks - asked <= KEEP_ASKS) continue
        last.delete(key)
        caches.kernels.delete(key)
        caches.sets.delete(key)
        caches.setParts.delete(key)
        caches.traced.delete(key)
        caches.tracedMakers.delete(key)
        caches.stages.delete(key)
        caches.meshStages.delete(key)
      }
    },
    clear() {
      last.clear()
      caches.kernels.clear()
      caches.sets.clear()
      caches.setParts.clear()
      caches.traced.clear()
      caches.tracedMakers.clear()
      caches.stages.clear()
      caches.meshStages.clear()
    },
  }
  return caches
}

type KernelCaches = ReturnType<typeof createKernelCaches>

/** The shapes the settings ask of the kernels, worked out once each. */
function createShapes() {
  let shapes = new WeakMap<ViewProbeSettings, ShapeOf>()
  return {
    /** The shape a settings object asks of the kernels, worked out once. */
    shapeOf(wanted: ViewProbeSettings) {
      let asked = shapes.get(wanted)
      if (!asked) {
        const shape = kernelShapeOf(wanted)
        shapes.set(wanted, (asked = { shape, key: shapeKey(shape), tracedKey: raysKey(shape) }))
      }
      return asked
    },
    /** The shape of `asked` for a cache stored in the format `light`, worked out once. */
    lightShapeOf(asked: ShapeOf, light: LightAtlasFormat, overflow = false) {
      if (asked.shape.light === light && !overflow) return asked
      const held = overflow ? (asked.byLightOverflow ??= new Map()) : (asked.byLight ??= new Map())
      let made = held.get(light)
      if (!made) {
        const shape = { ...asked.shape, light, overflow }
        held.set(light, (made = { shape, key: shapeKey(shape), tracedKey: asked.tracedKey }))
      }
      return made
    },
    /** The sources written for the last owner were cut to its limits (`groupWidth`): they are written again. */
    reset() {
      shapes = new WeakMap()
    },
  }
}

/** The key of the scene stages' kernels of `asked` for a cache stored in `light` (`tracedKeyOf`), made once. */
function tracedKeyOf(asked: ShapeOf, light: LightAtlasFormat) {
  const keys = (asked.tracedKeys ??= new Map())
  let key = keys.get(light)
  if (key === undefined) keys.set(light, (key = `${asked.tracedKey}|${light}`))
  return key
}

/** The key of the meshes' stage's kernel (`meshesFor`), whose text also depends on the amortized trace, made once. */
function meshKeyOf(asked: ShapeOf, light: LightAtlasFormat) {
  const keys = (asked.meshKeys ??= new Map())
  let key = keys.get(light)
  if (key === undefined)
    keys.set(
      light,
      (key = tracedKeyOf(asked, light) + variantKey('amortized', asked.shape.amortized)),
    )
  return key
}

/** The key of the kernel of the stage `stage` a pass adds to the probes of `asked` for a cache stored in `light` (`stageFor`), made once. */
function stageKeyOf(asked: ShapeOf, light: LightAtlasFormat, stage: ViewProbeStage) {
  const byLight = (asked.stageKeys ??= new Map())
  let keys = byLight.get(light)
  if (!keys) byLight.set(light, (keys = new Map()))
  let key = keys.get(stage.key)
  if (key === undefined) {
    const { side, samples } = asked.shape
    keys.set(stage.key, (key = `${side}x${samples.join('x')}|${light}|${stage.key}`))
  }
  return key
}

/** The methods of the store that make the kernels of the scene's stages, each kept by the shape it is made for. */
function sceneKernels(
  own: (device: GPUDevice) => void,
  shapeOf: (wanted: ViewProbeSettings) => ShapeOf,
  caches: KernelCaches,
): Pick<ViewProbeKernelStore, 'tracedMakerFor' | 'tracedKeyOf' | 'meshesFor' | 'stageFor'> {
  const { traced, tracedMakers, meshStages, stages } = caches
  return {
    tracedKeyOf: (wanted, light) => tracedKeyOf(shapeOf(wanted), light),
    tracedMakerFor(device, wanted, light) {
      own(device)
      const asked = shapeOf(wanted)
      const key = tracedKeyOf(asked, light)
      caches.used(key)
      let maker = tracedMakers.get(key)
      if (!maker) {
        caches.sweep()
        tracedMakers.set(key, (maker = tracedMakerOf(device, traced, key, asked, light)))
      }
      return maker
    },
    meshesFor(device, wanted, set) {
      own(device)
      const asked = shapeOf(wanted)
      const { light } = set.features
      const key = meshKeyOf(asked, light)
      caches.used(key)
      let kernel = meshStages.get(key)
      if (!kernel) {
        caches.sweep()
        meshStages.set(key, (kernel = meshStageKernel(device, { ...asked.shape, light }, set.cast)))
      }
      return kernel
    },
    stageFor(device, wanted, set, stage) {
      own(device)
      const asked = shapeOf(wanted)
      const { light } = set.features
      const key = stageKeyOf(asked, light, stage)
      caches.used(key)
      let kernel = stages.get(key)
      if (!kernel) {
        caches.sweep()
        stages.set(key, (kernel = startedScreenStage(device, { ...asked.shape, light }, stage)))
      }
      return kernel
    },
  }
}

/** The maker of the scene stage's kernels of `asked` for a cache stored in `light` on `device`, kept by `key` (`tracedMakerFor`), in a
 *  function of its own: the closure's scope, made where the maker was built, was made at every ask that found the maker kept. The maker
 *  keeps the plain shape of the first settings to ask, never the settings: the key tells everything the kernel is made of. */
function tracedMakerOf(
  device: GPUDevice,
  traced: KernelCaches['traced'],
  key: string,
  asked: ShapeOf,
  light: LightAtlasFormat,
) {
  const shape = { ...asked.shape, light }
  return (programs: SceneMaskPrograms) =>
    madeForPrograms(traced, key, programs, () => tracedSceneKernel(device, shape, programs))
}

/** What kernels asked of a device answer to (`askerOf`). */
type Asker = ViewProbeHearers

/** What kernels asked of `device` answer to while it still owns `store` (`ownerOf`): their landing, told to the store's `landed` once
 *  where an image was drawn without them meanwhile (`ViewProbeStore.drawnWithout`), and their refusal, the store's reason, told to its
 *  `refused` the first time the owner refuses — no frame asks for them again and every image is lit without the probes, which the
 *  metrics alone held. A device that no longer owns the store tells nothing. */
const askerOf = (
  store: ViewProbeStore,
  device: GPUDevice,
  ownerOf: () => GPUDevice | undefined,
): Asker => ({
  landed() {
    if (ownerOf() !== device || !store.drawnWithout) return
    store.drawnWithout = false
    store.hearers.landed()
  },
  refused(why) {
    if (ownerOf() !== device) return
    const first = store.reason === null
    store.reason = why
    if (first) store.hearers.refused(why)
  },
})

/** The view probes' kernels of `store` (`ViewProbeStore.kernels`), made at the first ask: a
 *  store that holds them makes none. */
export const viewProbeKernelsOf = (store: ViewProbeStore) =>
  (store.kernels ??= createKernelStore(store))

/** The kernels of `store`, none made: each made for the device that owns them, what was made for
 *  another dropped, and the store's reason with it. */
function createKernelStore(store: ViewProbeStore): ViewProbeKernelStore {
  let owner: GPUDevice | undefined
  const caches = createKernelCaches()
  const shapes = createShapes()
  const { shapeOf, lightShapeOf } = shapes
  /** Makes `device` the owner of what is kept: what was made for another is dropped. */
  const own = (device: GPUDevice) => {
    if (owner === device) return
    owner = device
    caches.clear()
    shapes.reset()
    store.reason = null
  }
  const askedBy = (device: GPUDevice) => askerOf(store, device, () => owner)
  return {
    kernelsFor(device, wanted, light, overflow) {
      own(device)
      caches.ask()
      const asked = lightShapeOf(shapeOf(wanted), light, overflow)
      caches.usedSet(asked.key)
      const set = caches.sets.get(asked.key)
      if (set) return set
      return assemble(device, caches, asked, askedBy)
    },
    ...sceneKernels(own, shapeOf, caches),
    occlusionFor(device, wanted) {
      own(device)
      caches.ask()
      return fieldOcclusionKernel(store, device, shapeOf(wanted), caches, askedBy)
    },
    dispose() {
      caches.clear()
      owner = undefined
    },
  }
}

/** The field's near occlusion kernel of `asked` (`ViewProbeKernelStore.occlusionFor`), its source written once for the
 *  shape, asked of `device` (`askedBy`) where it is not compiled yet: none until it lands, the image that asks it drawn without it
 *  meanwhile (`drawnWithout`). */
function fieldOcclusionKernel(
  store: ViewProbeStore,
  device: GPUDevice,
  asked: ShapeOf,
  caches: KernelCaches,
  askedBy: (device: GPUDevice) => Asker,
) {
  let part = asked.occlusion
  if (!part) {
    const source = occlusionSource(asked.shape)
    part = asked.occlusion = { name: 'occlusion', source, key: `occlusion|${source.key}` }
  }
  caches.used(part.key)
  const entry = caches.kernels.get(part.key)
  if (!entry) {
    caches.sweep()
    startKernels(device, caches, [part], askedBy(device))
  }
  const kernel = entry?.kernel as Kernel<'occlusion'> | undefined
  // The image asks it to draw: without it, it draws none of the occlusion.
  if (!kernel) store.drawnWithout = true
  return kernel
}

/** The kernels of the set of `asked`, their sources written once (`viewProbeSources`). */
function partsOf(device: GPUDevice, asked: ShapeOf) {
  const sources = Object.entries(
    viewProbeSources(
      asked.shape,
      groupWidth(device.limits),
      waveLanesOf(device, asked.shape),
      marchOf(device, asked.shape),
      hasSubgroups(device) ? 'native' : 'polyfill',
      hasFloat32Filterable(device.features),
    ),
  ) as [string, KernelSource<string>][]
  return sources.map(([name, source]) => ({
    name,
    source,
    key: `${name}|${source.key}`,
  }))
}

/** The kernels of the shape `asked` from what is compiled, those missing asked of `device` together off the frame (the frames
 *  drawn without the probes meanwhile, `track`); the set once all are made, else none. While the set compiles an ask walks its
 *  kernels in place and makes nothing. */
function assemble(
  device: GPUDevice,
  caches: KernelCaches,
  asked: ShapeOf,
  askedBy: (device: GPUDevice) => Asker,
) {
  const parts = (asked.parts ??= partsOf(device, asked))
  let missing = false,
    compiling = false
  // By index: a walk by `for…of` makes an iterator and a result a kernel, at every ask.
  for (let at = 0; at < parts.length; at++) {
    const part = parts[at]!
    caches.used(part.key)
    const entry = caches.kernels.get(part.key)
    if (!entry) missing = true
    else if (!entry.kernel) compiling = true
  }
  if (missing) {
    startMissing(device, caches, parts, askedBy)
    return undefined
  }
  if (compiling) return undefined
  return madeSet(caches, asked, parts)
}

/** The kernels of `parts` not kept yet, asked of `device` (`assemble`), in a function of its own: the scope of the filter's closure, made
 *  where it was built, was made at every ask of a set that compiles. */
function startMissing(
  device: GPUDevice,
  caches: KernelCaches,
  parts: readonly SetPart[],
  askedBy: (device: GPUDevice) => Asker,
) {
  caches.sweep()
  startKernels(
    device,
    caches,
    parts.filter((part) => !caches.kernels.has(part.key)),
    askedBy(device),
  )
}

/** The set of `asked` once every kernel of its `parts` is made, kept by its key. */
function madeSet(caches: KernelCaches, asked: ShapeOf, parts: readonly SetPart[]) {
  const made: Record<string, Kernel<string>> = {}
  for (const { name, key } of parts) made[name] = caches.kernels.get(key)!.kernel!
  const { occlusion, temporal, young, youngCopy, ...rest } = made
  const { extraAo, gatherMips, integrate, heightFog, nearBounce, light, amortized } = asked.shape
  // The kernels of the coarser levels of the filtered radiance are kept in the order of their levels.
  const mips: Kernel<string>[] = [],
    cast: Record<string, Kernel<string> | Kernel<string>[]> = { mips }
  for (const [name, kernel] of Object.entries(rest)) {
    const level = mipLevelOf(name)
    if (level) mips[+level - 1] = kernel
    else cast[name] = kernel
  }
  const set = {
    features: { extraAo, gatherMips, integrate, heightFog, nearBounce, light, amortized },
    occlusion,
    temporal,
    young,
    youngCopy,
    cast,
  } as unknown as ViewProbeKernels
  caches.sets.set(asked.key, set)
  caches.setParts.set(asked.key, parts)
  asked.parts = undefined
  return set
}

/** Asks `device` for the `missing` kernels together, their entries held until they land, which the store's hearer is told
 *  (`Asker.landed`); a refusal is the store's reason, told once (`Asker.refused`). */
function startKernels(
  device: GPUDevice,
  caches: KernelCaches,
  missing: readonly SetPart[],
  asker: Asker,
) {
  const entries = missing.map(({ key }) => {
    const entry: KernelEntry = {}
    caches.kernels.set(key, entry)
    return entry
  })
  // A refused kernel stays an entry without a pipeline: the set is never made, and no frame asks for it again. The refusal of a
  // device that is no longer the owner is none of the store's: its entries went with it.
  const compile = compileViewProbeKernels(
    device,
    missing.map(({ name, source }) => [name, source] as const),
  ).then(
    ({ value, refused }) => {
      if (!value) return asker.refused(refused ?? 'the device refused the view probes')
      for (const [at, { name }] of missing.entries()) entries[at].kernel = value[name]
      asker.landed()
    },
    (error: unknown) => asker.refused(String(error)),
  )
  track(device, compile, false, 'view probe kernels')
}
