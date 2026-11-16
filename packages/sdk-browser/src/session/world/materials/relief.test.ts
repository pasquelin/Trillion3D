// What a page material declares of its relief reaches its surface, as a table material's does: the
// normal map's strengths (`normalScale`), the occlusion map's (`aoMapIntensity`), a height map
// the tessellation displaces it by (`displacementMap`), and on a physical kind the volume's
// attenuation and the anisotropy the lighting draws.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { Vector2 } from '../../../../../sdk-core/src/world/math/vector2.ts'
import type { DrawnTriangles } from '../../../../../sdk-core/src/world/geometry/drawn.ts'
import { hostSurface, repaintHostSurface } from './surface.ts'
import { createWorldMaterials } from './materials.ts'
import { forEachMaterialTexture } from '../../../materials/classes/materialTextures.ts'
import {
  writeDisplacementRecord,
  createDisplacementRecords,
} from '../../../materials/table/displacementRecord.ts'
import { hasLightingLobes } from '../../../materials/surface/physicalLobes.ts'

const picture = () => new Texture({ width: 2, height: 2 })
/** The normal map's three factors a surface carries. */
const strengths = (s: ReturnType<typeof hostSurface>) => [
  s.normalScale,
  s.normalScaleY,
  s.tangentNormalScaleY,
]

test('a normal map’s strength is one number for both axes, a vector, or a pair; 1 unsaid', () => {
  const normalMap = picture()
  assert.deepEqual(strengths(hostSurface(material.meshStandard({ normalMap }))), [1, 1, 1])
  for (const [normalScale, x, y] of [
    [0.5, 0.5, 0.5],
    [new Vector2(2, -1), 2, -1],
    [[0.25, 3], 0.25, 3],
  ] as const) {
    const surface = hostSurface(material.meshStandard({ normalMap, normalScale }))
    assert.deepEqual(strengths(surface), [x, y, y], `${normalScale}`)
  }
  // A Lambert surface is lit and bends by its map; a basic one is unlit and reads none.
  assert.equal(hostSurface(material.meshLambert({ normalMap, normalScale: 0.3 })).normalScale, 0.3)
  assert.equal(hostSurface(material.meshBasic({ normalScale: 0.3 })).normalScale, 1)
})

test('an occlusion map’s strength reaches a lit surface, and a repaint moves it', () => {
  const paint = material.meshStandard({ aoMap: picture(), aoMapIntensity: 0.4 }),
    surface = hostSurface(paint)
  assert.equal(surface.aoIntensity, 0.4)
  paint.aoMapIntensity = 0.9
  repaintHostSurface(surface, paint, 'faces')
  assert.equal(surface.aoIntensity, 0.9)
  assert.equal(hostSurface(material.meshStandard()).aoIntensity, 1, 'unsaid, the map whole')
})

test('a vector written in place repaints its entry, which holds a copy of its own', () => {
  const table = createWorldMaterials()
  const paint = material.meshStandard({ normalMap: picture(), normalScale: new Vector2(1, 1) })
  const entry = table.entryOf(paint)
  const surface = table.surfaceOf(entry, {} as DrawnTriangles, false)
  ;(paint.normalScale as Vector2).set(0.5, 2)
  assert.equal(table.entryOf(paint), entry, 'a value: the entry is repainted, not copied')
  const painted = table.takeRepainted()
  assert.deepEqual(painted, [{ entry, values: true }])
  table.repaint(painted)
  assert.deepEqual(strengths(surface), [0.5, 2, 2])
  assert.notEqual(entry.material.normalScale, paint.normalScale, 'the entry shares no vector')
  assert.equal(paint.clone().normalScale === paint.normalScale, false, 'nor does a clone')
})

test('a height map displaces a page surface by the material’s numbers, a graph’s output in its place', () => {
  const displacementMap = picture()
  const paint = material.meshStandard({
    displacementMap,
    displacementMagnitude: 0.3,
    displacementCenter: 0.2,
    displacementFadeStart: 40,
    displacementFadeEnd: 10,
  })
  const surface = hostSurface(paint)
  assert.equal(surface.displacementMap, displacementMap)
  assert.deepEqual(surface.displacement, {
    magnitude: 0.3,
    center: 0.2,
    fade: { start: 40, end: 10 },
  })
  // The map lies in the data atlas and the tessellation's record names its slot.
  const data: object[] = []
  forEachMaterialTexture(surface, (texture, kind) => void (kind === 'data' && data.push(texture)))
  assert.deepEqual(data, [displacementMap])
  const records = createDisplacementRecords()
  const layers = { dataLayer: new Map([[displacementMap, 3]]) }
  assert.ok(writeDisplacementRecord(records, 0, surface, layers))
  assert.equal(records.count, 1)
  // Without a map nothing displaces; with a graph that wires the height, the graph's.
  assert.equal(
    hostSurface(material.meshStandard({ displacementMagnitude: 2 })).displacement,
    undefined,
  )
  const graph = material.graph('surface')
  graph.output('displacement', graph.constant(0.7))
  const wired = hostSurface(material.meshStandard({ graph, displacementMap }))
  assert.deepEqual([wired.displacementMap, wired.displacement?.magnitude], [undefined, 4])
})

test('a physical page material carries its volume’s attenuation and draws its anisotropy', () => {
  const glass = hostSurface(
    material.meshPhysical({ transmission: 1, attenuationDistance: 2, attenuationColor: 0xff0000 }),
  )
  assert.deepEqual([glass.attenuationDistance, glass.attenuationColor], [2, [1, 0, 0]])
  assert.equal(hasLightingLobes(hostSurface(material.meshPhysical({ anisotropy: 0.6 }))), true)
  assert.equal(hasLightingLobes(hostSurface(material.meshPhysical())), false)
})
