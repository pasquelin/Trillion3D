import { createEngineCamera } from '../../camera/engineCamera.ts'
import { readCameraWorld } from '../../camera/world.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import { collectClusterPages } from './collect.ts'
import { selectVisiblePages } from '../cut/cut.fixture.ts'
import { createHeldResidency } from '../cut/held.fixture.ts'
import { graphDraws } from './drawSource.ts'
import { manifestCulling } from '../dag/culling.fixture.ts'

export function dagFixture() {
  const positions: number[] = []
  for (let t = 0; t < 4; t++) {
    const x = -2 + t
    positions.push(x, -0.5, 0, x + 1, -0.5, 0, x + 0.5, 0.5, 0)
  }
  const geometry = new Geometry()
  geometry.setAttribute('position', G.floatAttribute(positions, 3))
  geometry.setIndex(G.indices([...Array(12).keys()]))
  const mesh = G.mesh(geometry, G.basicSurface({ side: G.DOUBLE_SIDE }))
  const source = new Group()
  source.add(mesh)
  const leftSphere = [-1, 0, 0, 1.2],
    rightSphere = [1, 0, 0, 1.2],
    rootSphere = [0, 0, 0, 2.3]
  const midError = 0.02,
    rootError = 0.2
  const leaf = (id: number) => ({
    id,
    url: `leaf${id}`,
    sha256: `leaf${id}`,
    bytes: 12,
    count: 3,
    min: [-2 + id, -0.5, 0],
    max: [-1 + id, 0.5, 0],
    role: 'exact' as const,
    level: 0,
    lodError: 0,
    sphere: [-1.5 + id, 0, 0, 0.6],
    parentError: midError,
    parentSphere: id < 2 ? leftSphere : rightSphere,
    group: id < 2 ? 0 : 1,
    source: null,
  })
  const pages = [
    leaf(0),
    leaf(1),
    leaf(2),
    leaf(3),
    {
      id: 4,
      url: 'mid-left',
      sha256: 'mid-left',
      bytes: 12,
      count: 3,
      min: [-2, -0.5, 0],
      max: [0, 0.5, 0],
      role: 'coarse' as const,
      level: 1,
      lodError: midError,
      sphere: leftSphere,
      parentError: rootError,
      parentSphere: rootSphere,
      group: 2,
      source: 0,
    },
    {
      id: 5,
      url: 'mid-right',
      sha256: 'mid-right',
      bytes: 12,
      count: 3,
      min: [0, -0.5, 0],
      max: [2, 0.5, 0],
      role: 'coarse' as const,
      level: 1,
      lodError: midError,
      sphere: rightSphere,
      parentError: rootError,
      parentSphere: rootSphere,
      group: 2,
      source: 1,
    },
    {
      id: 6,
      url: 'root',
      sha256: 'root',
      bytes: 12,
      count: 3,
      min: [-2, -0.5, 0],
      max: [2, 0.5, 0],
      role: 'coarse' as const,
      level: 2,
      lodError: rootError,
      sphere: rootSphere,
      parentError: null,
      parentSphere: null,
      group: null,
      source: 2,
    },
  ]
  const structure = {
    version: 1,
    roots: [6],
    groups: [
      { level: 1, error: midError, sphere: leftSphere, children: [0, 1], outputs: [4] },
      { level: 1, error: midError, sphere: rightSphere, children: [2, 3], outputs: [5] },
      { level: 2, error: rootError, sphere: rootSphere, children: [4, 5], outputs: [6] },
    ],
  }
  const metadata = {
    errorModel: 'dag-group-qem-v4',
    clusterStrategy: 'dag-groups',
    primitives: [
      {
        mesh: 0,
        primitive: 0,
        pass: 'exact-clusters',
        clusterStrategy: 'dag-groups' as const,
        pages,
        structure,
        culling: manifestCulling(pages),
      },
    ],
  } as unknown as ClusterManifest
  const indices = new Map(pages.map((page) => [page.url, new Uint32Array([0, 1, 2])]))
  for (let id = 0; id < 4; id++)
    indices.set(`leaf${id}`, new Uint32Array([id * 3, id * 3 + 1, id * 3 + 2]))
  const associations = new Map([[mesh, { meshes: 0, primitives: 0 }]])
  return {
    ...{ geometry, mesh, source, metadata, indices, associations },
    draws: graphDraws(source, associations),
  }
}

/** The test DAG (`dagFixture`) worn as a sprite that keeps its size on screen or not
 *  (`sizeAttenuation`), its material's sprite facts written in place. */
export function spriteDag(sizeAttenuation: boolean) {
  const fixture = dagFixture()
  Object.assign(fixture.mesh.material, { sprite: { rotation: 0, sizeAttenuation } })
  return fixture
}

/** The pages the collector reads of `fixture`'s scene under `options`: its roots, its pages. */
export const collectFixture = (
  fixture: Pick<ReturnType<typeof dagFixture>, 'source' | 'associations' | 'metadata' | 'indices'>,
  options?: Parameters<typeof collectClusterPages>[4],
) =>
  collectClusterPages(
    fixture.source,
    graphDraws(fixture.source, fixture.associations),
    fixture.metadata,
    fixture.indices,
    options,
  )

/** A view of `at` from `eye`, seeing as far as `far`. */
export function lookingAt(eye: readonly number[], at: readonly number[], far = 1000) {
  return G.aimed(G.perspectiveCamera(55, 16 / 9, 0.1, far), eye, at)
}

/** A view of the origin down -z from (0, 0, `z`). */
export const frontCamera = (z: number, far = 1000) => lookingAt([0, 0, z], [0, 0, 0], far)

export const wideCamera = () => frontCamera(5)

/** An oblique view of the origin from (3, 2, 9), as the zero-threshold cut tests decide under. */
export function obliqueCamera() {
  return G.aimed(G.perspectiveCamera(55, 16 / 9, 0.25, 500), [3, 2, 9])
}

const fixtureCam = createEngineCamera()

export function urls(
  fixture: ReturnType<typeof dagFixture>,
  pixelError: number,
  cam = wideCamera(),
) {
  const { roots } = collectFixture(fixture)
  return selectVisiblePages(roots, readCameraWorld(fixtureCam, cam), {
    pixelError,
    viewport: [1280, 720],
    held: createHeldResidency(),
  })
    .shown.map((page) => page.url)
    .sort()
}
