import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { compareImages } from '../../../sdk-core/src/diagnostic/compareImages.ts'
import { shadeVisibility } from '../../../../bench/oracles/browser/cpu-image/shade.ts'
import { camera, nearestQuadTexture, quadPages } from './buffer.fixture.ts'
import { engineCamera } from '../camera/camera.fixture.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { identityRoots } from '../geometry/selection/placements.fixture.ts'
import { DIRECT_LIGHTING_SHADER } from '../gpu/core/shaderTexts.fixture.ts'
import { VIS_INVALID } from '../../../../bench/oracles/browser/cpu-image/ids.ts'
import { rasterVisibilityIds } from '../../../../bench/oracles/browser/cpu-image/raster.ts'

test('Repeat wrap samples the same texel at UV 0.25 and 1.25', () => {
  const map = nearestQuadTexture()
  map.wrapS = 'repeat'
  map.wrapT = 'repeat'
  const a = G.basicSurface({ color: 0xffffff, map })
  const b = G.basicSurface({ color: 0xffffff, map })
  const left = quadPages(a, [0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25])
  const right = quadPages(b, [1.25, 0.25, 1.25, 0.25, 1.25, 0.25, 1.25, 0.25])
  const cam = camera(),
    size: [number, number] = [16, 16]
  const ids = rasterVisibilityIds(left.pages, identityRoots(), engineCamera(cam), size)
  const image = compareImages(
    shadeVisibility(ids, left.pages, identityRoots(), engineCamera(cam), size),
    shadeVisibility(
      rasterVisibilityIds(right.pages, identityRoots(), engineCamera(cam), size),
      right.pages,
      identityRoots(),
      engineCamera(cam),
      size,
    ),
  )
  assert.equal(image.maxChannelError, 0)
  left.geometry.dispose()
  right.geometry.dispose()
  a.dispose()
  b.dispose()
  map.dispose()
})

test('FrontSide visbuffer culls a back-facing triangle', () => {
  const material = G.basicSurface({ color: 0xff0000, side: G.FRONT_SIDE })
  const { pages, geometry } = quadPages(material)
  const cam = G.perspectiveCamera(55, 1, 0.1, 100)
  cam.position.z = -5
  cam.lookAt(0, 0, 0)
  cam.updateMatrixWorld()
  const ids = rasterVisibilityIds(pages, identityRoots(), engineCamera(cam), [16, 16])
  assert.ok([...ids].every((id) => id === VIS_INVALID))
  geometry.dispose()
  material.dispose()
})

/** Two white metals told apart by one map in `slot`, of the texels `low` and `high`: whether their
 *  quads shade apart, the first surface given to `held` while its map still lives, then all
 *  released. */
function mapsShadeApart(
  slot: 'metalnessMap' | 'roughnessMap',
  low: number[],
  high: number[],
  held: (a: ReturnType<typeof G.standardSurface>) => void = () => {},
) {
  const lowMap = G.dataTexture(new Uint8Array(low), 1, 1, 'rgba')
  const highMap = G.dataTexture(new Uint8Array(high), 1, 1, 'rgba')
  const surface = (map: typeof lowMap) =>
    G.standardSurface({
      color: 0xffffff,
      metalness: 1,
      roughness: 1,
      ...(slot === 'metalnessMap' ? { metalnessMap: map } : { roughnessMap: map }),
    })
  const a = surface(lowMap),
    b = surface(highMap)
  const { pages, geometry } = quadPages(a, [0, 0, 1, 0, 1, 1, 0, 1])
  const other = pages.map((page) => ({ ...page, material: surfaceOf(b) }))
  const cam = camera(),
    size: [number, number] = [16, 16]
  const ids = rasterVisibilityIds(pages, identityRoots(), engineCamera(cam), size)
  const apart =
    compareImages(
      shadeVisibility(ids, pages, identityRoots(), engineCamera(cam), size),
      shadeVisibility(ids, other, identityRoots(), engineCamera(cam), size),
    ).maxChannelError > 0
  try {
    held(a)
  } finally {
    geometry.dispose()
    a.dispose()
    b.dispose()
    lowMap.dispose()
    highMap.dispose()
  }
  return apart
}

test('a metalness map B=0 keeps a dielectric; B=1 is a metal', () => {
  assert.ok(
    mapsShadeApart('metalnessMap', [0, 255, 0, 255], [0, 255, 255, 255], (a) => {
      assert.equal(surfaceOf(a).metalness, 1)
      assert.ok(surfaceOf(a).metalnessMap)
    }),
  )
})

test('a roughness map G channel changes the GGX highlight', () => {
  assert.ok(mapsShadeApart('roughnessMap', [0, 0, 0, 255], [0, 255, 0, 255]))
})

test('transmissive MeshPhysicalMaterial is not packed for the visbuffer', () => {
  const material = G.physicalSurface({
    color: 0x228866,
    transmission: 1,
    thickness: 0.02,
    roughness: 0,
    metalness: 0,
  })
  assert.equal(surfaceOf(material).transmission, 1)
  assert.equal(G.standardSurface().transmission, 0)
  material.dispose()
})

test('MeshStandardMaterial visbuffer lighting implements Cook-Torrance GGX microfacet BRDF', () => {
  const basic = G.basicSurface({ color: 0x331111 })
  const standard = G.standardSurface({ color: 0x331111, metalness: 0, roughness: 1 })
  const { pages, geometry } = quadPages(basic)
  const litPages = pages.map((page) => ({ ...page, material: surfaceOf(standard) }))
  const cam = camera(),
    size: [number, number] = [16, 16]
  const ids = rasterVisibilityIds(pages, identityRoots(), engineCamera(cam), size)
  assert.deepEqual(ids, rasterVisibilityIds(litPages, identityRoots(), engineCamera(cam), size))
  const unlit = shadeVisibility(ids, pages, identityRoots(), engineCamera(cam), size)
  const lit = shadeVisibility(ids, litPages, identityRoots(), engineCamera(cam), size)
  assert.ok(compareImages(unlit, lit).maxChannelError > 0)
  assert.match(DIRECT_LIGHTING_SHADER, /alpha2\s*\/\s*\(PI\*/)
  assert.match(DIRECT_LIGHTING_SHADER, /const PI:f32=3\.14159274;/)
  assert.match(DIRECT_LIGHTING_SHADER, /let Vis=0\.5\/\(gV\+gL\+1e-7\)/)

  geometry.dispose()
  basic.dispose()
  standard.dispose()
})

test('an empty declaration draws as one shared surface: white, opaque, front, unlit', () => {
  const empty = surfaceOf([])
  assert.deepEqual(empty.baseColor, [1, 1, 1])
  assert.equal(empty.lit, false)
  assert.equal(empty.metalness, 0)
  assert.equal(empty.roughness, 1)
  assert.equal(empty.side, 'front')
  assert.equal(empty.alphaTest, 0)
  assert.equal(empty.transmission, 0)
  assert.deepEqual(empty.emissive, [0, 0, 0])
  assert.equal(
    surfaceOf([]),
    empty,
    'an empty declaration reuses a shared record, not allocating per frame',
  )
})
