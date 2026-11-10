// A pool's modules on the GPU (`webgpuParticles.ts`): when the page changed them
// (`ParticlePool.revision`), their words written again, the sets of modules its step and draw
// compile, its curves' table baked and its mesh shape's triangles uploaded, each made the first
// time it is needed; its step groups made again only where one of those buffers, or the image's
// step slots (`stepSlots.ts`), changed. Nothing is written or made at an image where nothing changed.
import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import type { ParticleMeshShape } from '../../../../sdk-core/src/fluids/particleModules.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { drawModules, moduleKey, stepModules, type StepModules } from './moduleSet.ts'
import { writeParams } from './paramWords.ts'
import { PARAMS } from './stepLayout.ts'
import { bakeCurves, curved, CURVE_FLOATS } from './curveTable.ts'
import { meshTriangles, triangleCount } from './meshShape.ts'
import type { DrawState } from './webgpuParticleDraw.ts'
import { refreshCorners } from './meshDraw.ts'
import type { StepSlots } from './stepSlots.ts'

/** A pool's GPU state: its draw's (`DrawState`, its ring among it), its step's buffers and groups,
 *  and what its modules were made from. */
export type PoolState = DrawState & {
  params: GPUBuffer
  partials: GPUBuffer
  args: GPUBuffer
  /** The capacity and the births an image its state and partial windows hold, the pool's shape
   *  they were last brought to (`poolReshape.ts`). */
  capacity: number
  emitPerFrame: number
  /** The pool's switches of space its particles were last re-expressed at (`ParticlePool.reframes`),
   *  and the words and the group a re-expression reads, made at the first. */
  reframes: number
  reframeWords?: GPUBuffer
  reframeGroup?: GPUBindGroup
  /** The step's and the bound's groups, made again when a table changes or the step slots grow
   *  (`generation`, theirs when made). */
  group?: GPUBindGroup
  bounds?: GPUBindGroup
  generation: number
  /** The count's group (`poolCount.ts`), the counts' words and the step slots' generation it was
   *  made on. */
  counter?: GPUBindGroup
  counterOf?: GPUBuffer
  counterAt?: number
  /** The scene depth's group a colliding step binds this image (`collisionWgsl.ts`). */
  sceneDepth?: GPUBindGroup
  /** A sorted pool's sort words, and its sort's group with the step slots' generation it was made
   *  on (`poolSort.ts`). */
  sortWords?: GPUBuffer
  sortGroup?: GPUBindGroup
  sortGroupAt?: number
  /** A mesh shape's triangles, and the shape they were made from. */
  mesh?: GPUBuffer
  meshOf?: ParticleMeshShape
  /** The pool's revision its modules were written at; -1 before the first. */
  revision: number
  /** Times the processor knew its window held no live particle — emptied, every particle dead,
   *  its state given back —: a count taken before the last is no one's (`poolCount.ts`). */
  epoch: number
  stepModules: StepModules
  stepKey: string
}

/** What the refresh makes its buffers and groups with: the device, the step's, the bound's and a
 *  re-expression's layouts, the word bound where a pool has no table, and the image's step slots. */
export type PoolBuffers = {
  device: GPUDevice
  layout: GPUBindGroupLayout
  boundLayout: GPUBindGroupLayout
  reframeLayout: GPUBindGroupLayout
  empty: GPUBuffer
  slots: StepSlots
}

const words = new Float32Array(new ArrayBuffer(PARAMS.words * 4)),
  table = new Float32Array(new ArrayBuffer(CURVE_FLOATS * 4))

/** A storage buffer of `bytes`, labelled `name`, written by the queue. */
function storageOf(device: GPUDevice, name: string, bytes: number) {
  return device.createBuffer({
    label: `${PARTICLES_PASS} ${name}`,
    size: bytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
}

/** The curves' table of `pool`, baked into `kept.curves` (made the first time); `true` when the
 *  buffer is new. */
function refreshCurves({ device }: PoolBuffers, kept: PoolState, pool: ParticlePool) {
  if (!curved(pool.spawn)) return false
  const fresh = !kept.curves
  kept.curves ??= storageOf(device, 'curves', CURVE_FLOATS * 4)
  device.queue.writeBuffer(kept.curves, 0, bakeCurves(table, pool.spawn))
  return fresh
}

/** The triangles of `pool`'s mesh shape in `kept.mesh`, uploaded when the shape is a new one, given
 *  back when it is no mesh; `fresh` when the buffer is new or gone. Returns their count too. */
function refreshMesh({ device }: PoolBuffers, kept: PoolState, pool: ParticlePool) {
  const shape = pool.spawn.shape,
    mesh = shape?.kind === 'mesh' ? shape : undefined
  if (kept.meshOf === mesh) return { fresh: false, triangles: mesh ? triangleCount(mesh) : 0 }
  kept.mesh?.destroy()
  kept.mesh = kept.meshOf = undefined
  if (!mesh) return { fresh: true, triangles: 0 }
  const { words: triangles, count } = meshTriangles(mesh)
  kept.mesh = storageOf(device, 'mesh', triangles.byteLength)
  device.queue.writeBuffer(kept.mesh, 0, triangles)
  kept.meshOf = mesh
  return { fresh: true, triangles: count }
}

/** `kept`'s modules brought to `pool`'s revision (`PoolState`); returns `kept`. */
export function refreshModules(buffers: PoolBuffers, kept: PoolState, pool: ParticlePool) {
  if (kept.revision !== pool.revision) remake(buffers, kept, pool)
  return kept
}

/** `kept`'s modules made again for `pool`'s revision. */
function remake(buffers: PoolBuffers, kept: PoolState, pool: ParticlePool) {
  const { device } = buffers
  kept.revision = pool.revision
  kept.stepModules = stepModules(pool.spawn)
  kept.stepKey = moduleKey(kept.stepModules)
  kept.look = drawModules(pool.spawn)
  kept.lookKey = moduleKey(kept.look)
  refreshCorners(device, kept, pool)
  const tableMade = refreshCurves(buffers, kept, pool)
  const { fresh, triangles } = refreshMesh(buffers, kept, pool)
  device.queue.writeBuffer(kept.params, 0, writeParams(words, pool.spawn, triangles))
  if (!tableMade && !fresh) return
  kept.group = undefined
  // The draw's group reads the table too: made again at its next draw.
  kept.depth = undefined
}

/** `kept`'s step and bound groups over the step slots sent this image: the step's made again when
 *  a table changed, both when the slots' buffer did (`StepSlots.generation`). */
export function stepGroups(buffers: PoolBuffers, kept: PoolState) {
  const { device, layout, boundLayout, empty, slots } = buffers
  const moved = kept.generation !== slots.generation
  if (kept.group && !moved) return
  const words = { buffer: slots.buffer!, size: slots.size },
    own = (...list: GPUBuffer[]) => list.map((buffer) => ({ buffer }))
  const tables = [kept.curves ?? empty, kept.mesh ?? empty]
  kept.group = device.createBindGroup({
    label: PARTICLES_PASS,
    layout,
    entries: sequentialEntries([words, ...own(kept.params, kept.state, kept.partials, ...tables)]),
  })
  if (moved)
    kept.bounds = device.createBindGroup({
      label: `${PARTICLES_PASS} bound`,
      layout: boundLayout,
      entries: sequentialEntries([words, ...own(kept.state, kept.partials, kept.args)]),
    })
  kept.generation = slots.generation
}
