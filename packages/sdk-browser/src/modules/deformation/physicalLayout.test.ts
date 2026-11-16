import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Color } from '../../../../sdk-core/src/world/math/color.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { createMaterialTable } from '../../materials/table/materialTable.ts'
import { BLEND_ITEM_WORDS, NO_PLACEMENT, writeBlendItemRecord } from '../../blend/items.ts'
import { emptyGeometryBlock } from '../../geometry/rows/page/pageRowMaterial.ts'
import { BLEND_ITEM_SHIPPED } from '../../blend/itemLayout.fixture.ts'

const material = () =>
  G.physicalSurface({
    side: 'double',
    transmission: 0.5,
    thickness: 2,
    subsurfaceColor: new Color().setRGB(0.25, 0.5, 0.75),
  })

test("a transparent item's deformation words and its root's placement are its own, its neighbour's untouched", () => {
  const floats = new Float32Array(BLEND_ITEM_WORDS * 2),
    words = new Uint32Array(floats.buffer)
  const write = (rankOfWorld: (world: object, none: number) => number) =>
    writeBlendItemRecord(
      floats,
      words,
      1,
      {
        surface: surfaceOf(material()),
        priority: 0,
        matrix: new Matrix4(),
        flags: 1,
        sourceGeometry: new Geometry(),
        geometry: emptyGeometryBlock(),
      },
      {
        mapLayer: new Map(),
        dataLayer: new Map(),
        deformation: { wordOfWorld: () => 123, rankOfWorld },
        materialTable: createMaterialTable(),
      },
    )
  write(() => 7)
  const base = BLEND_ITEM_WORDS
  assert.ok(floats.subarray(0, base).every((value) => value === 0))
  const { at } = BLEND_ITEM_SHIPPED
  assert.equal(words[base + at.deform], 123)
  // The rank its root's placement holds in the cut's worlds, where the layers' motion reads its poses.
  assert.equal(words[base + at.placement], 7)
  // No root of the cut places it: none, its motion one the poses cannot tell.
  write((_, none) => none)
  assert.equal(words[base + at.placement], NO_PLACEMENT)
})
