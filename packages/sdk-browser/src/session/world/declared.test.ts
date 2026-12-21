// A world's session opens without waiting for its scene's cuts (#1677): it opens on what landed,
// the meshes still on their way declared to it — the surface each will wear, the attributes its
// pages will carry, whether it blends —, so its preparation chooses its programs by them as by its
// pages; each joins it as its cut lands, and the list empties once they all joined. What a mesh
// declares is what its pages carry once cut: the classes started ahead are those its rows draw under.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { collectClusterPages } from '../../geometry/selection/collect.ts'
import { emptyGeometryBlock, rowGeometry } from '../../geometry/rows/page/pageRowMaterial.ts'
import { dynamicWorld } from './dynamic/dynamic.fixture.ts'

/** A sheet its page rewrites — it lands at once, uncut — and meshes cut off the frame, each in a
 *  material of its own: a box, a box coloured by vertex, a pane that blends, dots and a line. */
function scene() {
  const world = dynamicWorld()
  const sheet = geometry.plane(1, 1, 4, 4)
  sheet.usage = 'dynamic'
  const coloured = geometry.box(1, 1, 1)
  const corners = coloured.attributes.position.count
  coloured.setAttribute('color', new BufferAttribute(new Float32Array(corners * 3).fill(0.5), 3))
  const strip = geometry.box(1, 1, 1)
  const meshes = [
    object.mesh(sheet, material.meshStandard({ color: '#808080' })),
    object.mesh(geometry.box(1, 1, 1), material.meshStandard({ color: '#3c8ce0' })),
    object.mesh(coloured, material.meshStandard({ vertexColors: true })),
    object.mesh(
      geometry.plane(2, 2),
      material.meshStandard({ color: '#ffffff', transparent: true, opacity: 0.4 }),
    ),
    object.points(geometry.box(1, 1, 1), material.points({ size: 0.1, color: '#ff0000' })),
    object.lineSegments(strip, material.line({ color: '#00ff00' })),
  ]
  meshes.forEach((mesh, at) => mesh.position.set(at * 3, 0, 0))
  for (const mesh of meshes) world.scene.add(mesh)
  return world
}

/** The attributes a record of the session's pages carries, as a class reads them. */
const carried = (rec: Parameters<typeof rowGeometry>[0]) => {
  const { hasUv, hasNormal, hasTangent, hasColor, hasExtraUv } = rowGeometry(
    rec,
    new Map(),
    emptyGeometryBlock(),
  )!
  return { hasUv, hasNormal, hasTangent, hasColor, hasExtraUv: !!hasExtraUv }
}

test('a world opens before its cuts land, the meshes on their way declared to it, each joining as it lands; the list empties once they joined', async () => {
  const world = scene()
  await world.frame()
  const [source] = world.sources,
    [options] = world.opened
  assert.equal(world.sources.length, 1, 'one session opened')
  assert.equal(source.scene.draws.length, 1, 'on the sheet alone, which landed first')
  const declared = options.declared!
  const surfaces = world.declared[0]!
  assert.equal(surfaces.length, 5, 'the five meshes still cut declared as it opened')
  assert.deepEqual(
    surfaces.map(({ blended }) => blended),
    [false, false, true, false, false],
    'the pane blends',
  )
  await world.runtime.settled()
  assert.equal(world.added.length, 5, 'each joined as its cut landed')
  assert.deepEqual(declared.surfaces, [], 'all joined: none declared any more')
  // What each declared is what its pages carry: the surface they wear, the attributes, the blend.
  const metadata = { ...source.metadata, primitives: world.primitives }
  const { allPages } = collectClusterPages(source.scene.source, world.added, metadata, new Map(), {
    allowMissing: true,
  })
  for (const said of surfaces) {
    const pages = allPages.filter((rec) => rec.material === said.surface)
    assert.ok(pages.length > 0, 'its pages wear the surface it declared')
    for (const rec of pages) {
      assert.equal(rec.transparent, said.blended)
      assert.deepEqual(carried(rec), { ...said.geometry, hasExtraUv: false })
    }
  }
  world.end()
})
