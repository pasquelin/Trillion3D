// The rest grid's scenes: small worlds of named triangles, each one primitive of one exact root
// cluster (`exactPrimitive`, `rootPage`), drawn in the opaque pass or the blended one, wearing a plain
// surface or one whose graph reads the world's time in a vertex offset, a cutout or a colour; and
// their lights — a sun, a lamp near the main view, distant lamps each seen by one view alone.
import '../materials/graph/compilerHeld.fixture.ts'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Group, type Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'
import type { SceneLight } from '../../../sdk-core/src/scene/light/contracts.ts'
import { triangleGeometry } from '../session/engine/pagesEngineScenes.fixture.ts'
import {
  DAG,
  MANIFEST_IDENTITY,
  dagRoots,
  exactPrimitive,
} from '../session/engine/pagesEngine.fixture.ts'
import { rootPage } from './backend/rootPages.fixture.ts'
import { awayCamera } from './backend/drawnQuad.fixture.ts'
import {
  graphDraws,
  type DrawAssociations,
  type DrawRanks,
} from '../geometry/selection/drawSource.ts'
import type { PageSurface } from '../geometry/pages/surface.ts'

/** A member of a grid's scene: its name, its triangle's three corners, its surface, and whether it
 *  draws in the blended pass. */
export interface GridMember {
  name: string
  corners: readonly number[]
  surface: PageSurface
  blend?: boolean
}

/** The box a member's corners span, as its root cluster's bounds. */
function boundsOf(corners: readonly number[]) {
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity]
  for (let at = 0; at < corners.length; at++) {
    min[at % 3] = Math.min(min[at % 3], corners[at])
    max[at % 3] = Math.max(max[at % 3], corners[at])
  }
  return { min, max }
}

/** The scene of `members`, as a session is handed it: its graph, its manifest of one primitive a
 *  member (the blended ones in the blended pass), their indices and their draws; `meshes` by name. */
export function gridScene(members: readonly GridMember[]) {
  const source = new Group()
  const meshes = members.map(({ name, corners, surface }) => {
    const mesh = G.mesh(triangleGeometry([...corners]), surface)
    mesh.name = name
    source.add(mesh)
    return mesh
  })
  const primitives = members.map(({ corners, blend }, k) => {
    const { min, max } = boundsOf(corners)
    const primitive = exactPrimitive(dagRoots([rootPage(String(k), min, max)]), k)
    return blend ? { ...primitive, pass: 'clustered-blend' } : primitive
  })
  const metadata = { ...DAG, ...MANIFEST_IDENTITY, primitives } as unknown as ClusterManifest
  const indices = new Map<string, Uint32Array>(
    members.map((_, k) => [String(k), new Uint32Array([0, 1, 2])]),
  )
  const associations: DrawAssociations = new Map<Object3D, DrawRanks>(
    meshes.map((mesh, k) => [mesh, { meshes: k, primitives: 0 }]),
  )
  const draws = graphDraws(source, associations)
  return { source, metadata, indices, associations, draws, meshes, members }
}

/** A grid's scene (`gridScene`). */
export type GridScene = ReturnType<typeof gridScene>

/** The member of `scene` named `name`. */
export function memberOf(scene: GridScene, name: string) {
  const mesh = scene.meshes.find((made) => made.name === name)
  if (!mesh) throw new Error(`no member ${name}`)
  return mesh
}

/** An opaque surface of `color`. */
const opaque = (color = 0x808080) => G.standardSurface({ color })

/** What a surface's graph drives by the world's time (`MaterialGraph.time`): its vertices
 *  (`worldPositionOffset`), its cutout (`opacityMask`) or its colour alone (`baseColor`). */
export type ClockedOutput = 'worldPositionOffset' | 'opacityMask' | 'baseColor'

/** A surface whose graph drives `output` by a wave of the world's time, a second a period. */
function clocked(output: ClockedOutput) {
  const g = material.graph('surface')
  const wave = g.sine(g.time(), 1)
  if (output === 'opacityMask') g.output(output, wave)
  else g.output(output, g.multiply(wave, g.constant(0.2, 0.1, 0)))
  return G.standardSurface({ graph: g, maxWorldPositionOffset: 0.3, opacityMaskClipValue: 0.5 })
}

/** A single-layer water surface: a surface is water only where its graph wires a water output
 *  (`isWaterGraph`) — the model's name alone draws a plain translucent layer —; a colour and the
 *  scattering of its volume wired, as the engine's shader texts' water is
 *  (`../gpu/core/engineShaders.blend.fixture.ts`). */
function water() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.1, 0.3, 0.5))
  g.output('scatteringCoefficients', g.constant(0.01, 0.02, 0.03))
  return G.standardSurface({ graph: g, transparent: true, opacity: 0.8 })
}

/** The members the grid's scenes draw from, by role. */
export const MEMBERS = {
  /** The floor, facing the main view, under every caster. */
  floor: () => ({ name: 'floor', corners: [-2, -2, 0, 2, -2, 0, 0, 2, 0], surface: opaque() }),
  /** An opaque caster between the floor and the main view. */
  caster: () => ({
    name: 'caster',
    corners: [-0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0, 0.5, 0.5],
    surface: opaque(0xc04020),
  }),
  /** A caster whose graph drives `output` by the world's time. */
  clocked: (output: ClockedOutput) => ({
    name: `clocked-${output}`,
    corners: [0.8, -0.5, 0.3, 1.5, -0.5, 0.3, 1.2, 0.5, 0.3],
    surface: clocked(output),
  }),
  /** A translucent pane, drawn sorted (`orderIndependentTranslucency`, on by default). */
  pane: () => ({
    name: 'pane',
    corners: [-1, -1, 1, 1, -1, 1, 0, 1, 1],
    surface: G.standardSurface({ color: 0x3060ff, transparent: true, opacity: 0.5 }),
    blend: true,
  }),
  /** A single-layer water surface under the caster. */
  water: () => ({
    name: 'water',
    corners: [-2, -2, 0.1, 2, -2, 0.1, 0, 2, 0.1],
    surface: water(),
    blend: true,
  }),
  /** A member behind the main view, both its faces drawn, in a page view looking back
   *  (`backCamera`) alone. */
  behind: () => ({
    name: 'behind',
    corners: [-1, -1, 8, 1, -1, 8, 0, 1, 8],
    surface: G.standardSurface({ color: 0x20c040, side: G.DOUBLE_SIDE }),
  }),
} satisfies Record<string, (...args: never[]) => GridMember>

/** A page view's camera looking away from the main view's scene, at the members behind it. */
export const backCamera = awayCamera

/** The sun every scene is lit by: from behind the main view, casting. */
export const SUN: SceneLight = {
  ...{ id: 'sun', kind: 'directional', direction: [0.2, -0.4, -1], color: [1, 1, 1] },
  ...{ intensity: 1, castsShadow: true },
}

/** A casting spot named `id` at `position`, shining along `direction` over 2 m. */
const spot = (
  id: string,
  position: [number, number, number],
  direction: [number, number, number],
): SceneLight => ({
  ...{ id, kind: 'spot', position, direction, range: 2, color: [1, 1, 1] },
  ...{ outerConeAngle: 0.6, innerConeAngle: 0.2, intensity: 1, castsShadow: true },
})

/** A lamp over the caster, in the main view alone. */
export const FRONT_LAMP = spot('front', [0, 0, 1.5], [0, 0, -1])
/** A lamp over the member behind the main view, in a page view looking back alone. */
export const BACK_LAMP = spot('back', [0, 0, 6.5], [0, 0, 1])
/** The lamps' shadows taken at the grid's size, for a row that is about them: on views 32 pixels
 *  wide a lamp's shadow is some 17 texels across, under the fade's least (`shadowMinResolution`,
 *  32), and the local lights' gate takes it away (`vsmLocalShadowGate`): no map, no turn of it, a
 *  row on it testing nothing. With no fade every size is whole. */
export const LAMP_SHADOWS = { shadowFadeResolution: 0 }
