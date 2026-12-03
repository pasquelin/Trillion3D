// Performance bench: what a world's dynamic geometry costs a frame, now that a geometry its rewrites
// turned dynamic rests static once quiet (`session/world/dynamic/dynamicSettle.ts`, its timer's alone).
// A still world — meshes never rewritten, others declared dynamic — times its frame: the uploads and
// the frame told. A stroke — meshes the world turned dynamic, each rewritten a vertex a frame — times
// a frame of reads and uploads, the reads now starting the quiet window again. Run on the code before
// the rest and after it, interleaved run by run, the two say what a still world and a drag pay.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import { createWorldDynamic } from '../../../packages/sdk-browser/src/session/world/dynamic/dynamic.ts'
import { measure } from '../../core/measure.ts'
import { rapport } from '../../core/report.ts'
import '../../../packages/sdk-browser/src/wasm/sdkWasm.fixture.ts'

/** The meshes of each case. */
const MESHES = 32

type WorldDynamic = ReturnType<typeof createWorldDynamic>

/** Every upload taken, weighed at its own bytes. */
const uploads = {
  weigh: (_: unknown, __: unknown, bytes: number) => bytes,
  write: () => true,
  renewed: () => false,
}

/** A mesh of a small plane, `declared` dynamic or not. */
function sheet(declared: boolean) {
  const plane = geometry.plane(1, 1, 8, 8)
  if (declared) plane.usage = 'dynamic'
  return object.mesh(plane, material.meshStandard({}))
}

/** Reads `mesh` as the world's table reads it: the dynamic resource where its geometry takes one. */
const read = async (dynamic: WorldDynamic, mesh: Mesh) =>
  dynamic.wants(mesh) && (await dynamic.of(mesh, 'faces', {}, false, () => {}))

/** One frame's end of the dynamic geometry: the uploads, the frame told. Returns the bytes
 *  uploaded. */
function frameEnd(dynamic: WorldDynamic) {
  dynamic.upload(1 << 30, uploads)
  const metrics: { dynamicUploadBytes?: number } = {}
  dynamic.drew(metrics)
  return metrics.dynamicUploadBytes ?? 0
}

/** A world of `MESHES` meshes never rewritten and `MESHES` declared dynamic, each read once. */
async function stillWorld() {
  const dynamic: WorldDynamic = createWorldDynamic(undefined, { cuts: 0 })
  for (let k = 0; k < MESHES; k++) {
    await read(dynamic, sheet(false))
    await read(dynamic, sheet(true))
  }
  frameEnd(dynamic)
  return dynamic
}

/** A world of `MESHES` meshes its rewrites turned dynamic: `frame` rewrites a vertex of each, reads
 *  them, and ends the frame. */
async function stroke() {
  const dynamic: WorldDynamic = createWorldDynamic(undefined, { cuts: 0 })
  const meshes = Array.from({ length: MESHES }, () => sheet(false))
  let turn = 0
  const frame = async () => {
    turn++
    for (const mesh of meshes) {
      const position = mesh.geometry.attributes.position
      position.setZ(40, (turn % 100) / 1000)
      position.needsUpdate = true
      await read(dynamic, mesh)
    }
    return frameEnd(dynamic)
  }
  for (let k = 0; k < 4; k++) await frame()
  return frame
}

const options = { warmup: 20, tours: 200, budgetMs: 3000 }
const still = await stillWorld()
const file = 'packages/sdk-browser/src/session/world/dynamic/dynamic.ts'

const quiet = await measure({
  name: 'a still world: its dynamic geometry a frame',
  fichier: file,
  cas: [{ name: `${MESHES} still meshes, ${MESHES} declared dynamic`, input: still, size: 1 }],
  calculation: (dynamic) => frameEnd(dynamic),
  expected: () => 0,
  motif: 'nothing is uploaded',
  options,
})

const stroked = await stroke()
const drag = await measure({
  name: 'a stroke: its dynamic geometry a frame',
  fichier: file,
  cas: [{ name: `${MESHES} meshes turned dynamic, a vertex each`, input: stroked, size: MESHES }],
  calculation: (frame) => frame(),
  expected: () => MESHES * 12,
  motif: 'every rewrite read and uploaded: one position of each mesh',
  options,
})

rapport('dynamic-settle', [quiet, drag], 'a frame uploads what its rewrites wrote, no more')
