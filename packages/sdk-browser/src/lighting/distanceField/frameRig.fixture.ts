// The distance fields' own frame wiring on the fake device (`frame.ts`), over placements of one
// mesh's field whose mips hold no brick: what the tests of a frame's images make it of.
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { createShadowMobility } from '../shadows/casters/mobility.ts'
import type { ClusterRoot } from '../../geometry/selection/types.ts'
import { encodeDistanceFields } from './frame.ts'

const mip = (dims: number[]) => ({
  indirectionSize: dims,
  distanceScale: 1,
  distanceBias: 0,
  volumeToVirtualUvScale: [1, 1, 1],
  volumeToVirtualUvAdd: [0, 0, 0],
  brickCount: 0,
  indirection: new Uint32Array(dims[0] * dims[1] * dims[2]).fill(0xffffffff),
  bricks: new Uint8Array(0),
})

const field = {
  mesh: 0,
  hlodCell: false,
  tile: 0,
  mostlyTwoSided: false,
  min: [-1, -1, -1],
  max: [1, 1, 1],
  mips: [mip([1, 1, 1]), mip([1, 2, 1]), mip([2, 2, 1])],
} as unknown as MeshField

/** The frame's own wiring over `count` placements on the fake device, the `k`th at `at(k)` metres:
 *  an image, how many times it asked whether one moves, and the causes its gate was told. */
export function rig(count: number, at = (k: number): readonly number[] => [k * 10, 0, 0]) {
  const gpu = fakeDevice()
  const mobility = createShadowMobility()
  const asked = { now: 0 }
  const told: number[] = []
  const gate = { resourcesChanged: (cause: number) => void told.push(cause) }
  const moves = mobility.moves
  mobility.moves = (rank: number) => (asked.now++, moves(rank))
  const roots = Array.from({ length: count }, (_, k) => {
    const elements = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...at(k), 1])
    return { mesh: 0, pages: [], world: { elements }, worldAt: 0 } as unknown as ClusterRoot<never>
  })
  mobility.ensure(count, (rank) => roots[rank].world.elements)
  const main = {}
  const rt = {
    views: { active: main, main },
    context: { distanceFields: [field] },
    layout: { selectionRoots: roots },
    lights: { mobility },
    // What every session holds: no reflection of the view (`gpu.reflection`), whose settings say
    // whether rays march through the field: none marched.
    vis: { materialTable: { holds: () => false } },
    gpu: {},
    run: { frame: 0, gate },
    diag: { diagnosticFailure: () => undefined },
  } as unknown as WebgpuPagesRuntime
  const cam = { eye: [0, 0, 0] } as unknown as EngineCamera
  const image = async () => {
    encodeDistanceFields(rt, gpu.device, gpu.device.createCommandEncoder(), cam, undefined)
    await 0
  }
  return { gpu, mobility, asked, told, roots, rt, image }
}
