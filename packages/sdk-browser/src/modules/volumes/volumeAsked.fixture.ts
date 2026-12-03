// A view's density volumes asked their resources (`volumeResourcesOf`) on the kit's device,
// with no frame around them: volumes of one graph that reads a sparse volume, under the ids a test
// names, once their kernels landed. For the resources' tests (`volumeResourcesAlloc.test.ts`,
// `volumesGone.test.ts`).
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { ResolvedDensityVolume } from '../../../../sdk-core/src/scene/densityVolume/contracts.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { SparseVolumeEntry, SparseVolumeFrame } from './file/sparseVolumeFile.ts'
import type { SparseVolumes } from './file/sparseVolumeLoad.ts'
import type { State } from './liveShadingState.ts'
import { volumeResourcesOf } from './liveShadingResources.ts'
import { NO_LOD, type LodValue } from './volumeLod.ts'

/** A frame of one level and no tile: its page table of one page, no attribute texture. */
const frame = {
  mipCount: 1,
  pageCount: 0,
  tileCount: 0,
  resolution: [32, 32, 32],
  min: [0, 0, 0],
  max: [32, 32, 32],
  pageTableResolution: [1, 1, 1],
  pageTableMin: [0, 0, 0],
  pageTableMax: [1, 1, 1],
  formats: [0, 0],
  fallback: [new Float32Array(4), new Float32Array(4)],
  mipPages: new Uint32Array(2),
  coords: new Uint32Array(0),
  tileIndices: new Uint32Array(0),
  parents: new Uint32Array(0),
  tileOffsets: new Uint32Array(0),
  voxelsA: new Uint16Array(0),
  data: new Uint8Array(0),
} as unknown as SparseVolumeFrame

/** A view of the kit's device asking the resources of volumes of a graph that reads its sparse
 *  volume (`ask`, by the volume's id, at `lod`), once their kernels landed; the view's state, the
 *  textures the device made and those it destroyed. The material graph's compiler is the test's to load first
 *  (`compilerHeld.fixture.ts`). */
export async function askedVolumes() {
  // Room for the graph's sparse volume beside the march's own textures (`sparseAllowed`).
  const { device, destroyed } = fakeDevice({ limits: { maxSampledTexturesPerShaderStage: 32 } })
  let textures = 0
  const createTexture = device.createTexture.bind(device)
  device.createTexture = (descriptor) => (textures++, createTexture(descriptor))
  const g = material.graph('volume')
  const sampled = g.channel(g.sparseVolumeTextureSample(0), 'rgb')
  g.output('emissive', g.multiply(sampled, g.scalarParameter('density', 2)))
  const entry = {
    node: 0,
    uri: 'smoke',
    resolution: [32, 32, 32],
    mipLevels: 1,
    frames: [{ offset: 0, bytes: 0, matrix: [] }],
  } as unknown as SparseVolumeEntry
  const sparse: SparseVolumes = {
    volumes: [entry],
    volumeOfNode: (node) => (node === 0 ? entry : undefined),
    frame: () => frame,
  }
  // The scene's part is made on the view's device (`sceneOf`): its uploads are retired there.
  const held = {
    device,
    scene: {
      device,
      programs: new WeakMap(),
      uploads: new Map(),
      frames: new Map(),
      closed: false,
    },
    caches: new Map(),
    buffers: new Map(),
    steps: new Map(),
  } as unknown as State
  const rt = {
    diag: { diagnosticFailure() {} },
    run: { gate: { resourcesChanged() {} } },
  } as unknown as WebgpuPagesRuntime
  const settings = () => 0
  const c = { held, rt, device, sparse, settings, beerFormat: 'rgba16float' as const }
  type Placed = { volume: ResolvedDensityVolume; entry: SparseVolumeEntry; index: number }
  const placements = new Map<string, Placed>()
  const placedOf = (id: string) => {
    let placed = placements.get(id)
    if (!placed) {
      const volume = { id, source: 0, graph: g, lightingDownsampleFactor: 2 }
      placed = { volume: volume as unknown as ResolvedDensityVolume, entry, index: 0 }
      placements.set(id, placed)
    }
    return placed
  }
  const ask = (id = 'smoke', lod: LodValue = NO_LOD) =>
    volumeResourcesOf(c, placedOf(id), lod, false, 'plain')
  assert.equal(ask(), undefined, 'none while its kernels compile')
  for (let turn = 0; turn < 5; turn++) await new Promise((land) => setImmediate(land))
  const volumeOf = (id: string) => placedOf(id).volume
  return { device, destroyed, held, ask, volumeOf, textures: () => textures }
}
