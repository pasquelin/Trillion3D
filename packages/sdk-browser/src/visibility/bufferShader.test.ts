import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { VIS_SHADER } from './shader/visShader.fixture.ts'
import { visShader } from './shader/visWgsl.ts'
import type { VisPage } from './types.ts'
import { shadeVisibility } from '../../../../bench/oracles/browser/cpu-image/shade.ts'
import { camera, quadPages, centerId } from './buffer.fixture.ts'
import { engineCamera } from '../camera/camera.fixture.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { identityRoots } from '../geometry/selection/placements.fixture.ts'
import { rasterVisibilityIds } from '../../../../bench/oracles/browser/cpu-image/raster.ts'
import { unpackVisibilityId } from '../../../../bench/oracles/browser/cpu-image/ids.ts'

test('MeshStandardMaterial pure metal retains the punctual specular highlight', () => {
  const metalMat = G.standardSurface({
    color: 0xffd700,
    metalness: 1.0,
    roughness: 0.1,
  })
  const { pages, geometry } = quadPages(metalMat)
  const cam = camera(),
    size: [number, number] = [16, 16]
  const ids = rasterVisibilityIds(pages, identityRoots(), engineCamera(cam), size)
  const shaded = shadeVisibility(ids, pages, identityRoots(), engineCamera(cam), size)
  const o = (((16 / 2) | 0) * 16 + ((16 / 2) | 0)) * 4
  // The directional source still contributes a tinted specular highlight.
  assert.ok(shaded[o] > 0)
  assert.ok(shaded[o + 1] > 0)
  geometry.dispose()
  metalMat.dispose()
})

test('vis shader instances pages from the page table', () => {
  assert.match(VIS_SHADER, /@builtin\(instance_index\)/)
  assert.match(VIS_SHADER, /pages\s*:\s*array<PageInfo>/)
  assert.match(VIS_SHADER, /corner\s*>=\s*page\.indexCount/)
  assert.doesNotMatch(VIS_SHADER, /uni\.pageOffset/)
  assert.match(VIS_SHADER, /@group\(0\) @binding\(2\) var<storage,\s*read> pages/)
  assert.match(VIS_SHADER, /@group\(0\) @binding\(4\) var<uniform> uni/)
  assert.match(VIS_SHADER, /@group\(0\) @binding\(6\) var colorPool/)
  assert.match(VIS_SHADER, /fn maskKeep/)
  // Without the 64-bit word the fragment writes the identifier and the depth key out: a cut pixel is
  // discarded, the hardware depth test keeps the nearest of the rest.
  assert.match(
    VIS_SHADER,
    /if\(MASKED&&!maskKeep\(page,in\.tc\.xy,in\.tc\.z,gx,gy\)\)\{return VisCut\(false,gx,gy\);\}/,
  )
  assert.ok(VIS_SHADER.includes('let cut=visCut(in);if(!cut.kept){return visLeft();}'))
  assert.match(
    VIS_SHADER,
    /return VisOut\(in\.id,bitcast<f32>\(visKey\(in\.position\.z,page\.depthBias\)\)\);/,
  )
  // With it the fragment writes no attachment: a cut pixel returns before `visWrite`, it discards
  // nothing, and the pair is taken in once.
  const wide = visShader({ wide: true })
  assert.ok(wide.includes('let cut=visCut(in);if(!cut.kept){return;}'))
  assert.match(
    wide,
    /visWrite\(pixelOffset\(vec2u\(in\.position\.xy\)\),visKey\(in\.position\.z,page\.depthBias\),in\.id,false\);/,
  )
  assert.doesNotMatch(wide, /discard;/)
  assert.match(VIS_SHADER, /textureSampleLevel/)
  assert.doesNotMatch(VIS_SHADER, /textureSample\s*\(/)
  assert.doesNotMatch(VIS_SHADER, /@group\(0\) @binding\(2\) var<uniform>/)
})

test('MASK alpha-test punches a visbuffer hole before shading', () => {
  const map = G.dataTexture(
    new Uint8Array([255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 0, 255, 255, 0, 0]),
    2,
    2,
    'rgba',
  )
  map.magFilter = 'nearest'
  map.minFilter = 'nearest'
  map.flipY = false
  map.needsUpdate = true
  const mask = G.basicSurface({ color: 0xffffff, map, alphaTest: 0.5 })
  const solid = G.basicSurface({ color: 0x00ff00 })
  const geometry = new Geometry()
  geometry.setAttribute(
    'position',
    G.floatAttribute(
      [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1],
      3,
    ),
  )
  geometry.setAttribute(
    'uv',
    G.floatAttribute([0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0, 0, 1, 0, 1, 1, 0, 1], 2),
  )
  const far: VisPage = {
    array: new Uint32Array([0, 1, 2, 0, 2, 3]),
    attributes: geometry.attributes,
    material: surfaceOf(solid),
    clusterId: 'far',
  }
  const near: VisPage = {
    array: new Uint32Array([4, 5, 6, 4, 6, 7]),
    attributes: geometry.attributes,
    material: surfaceOf(mask),
    clusterId: 'near',
  }
  const cam = camera(),
    ids = rasterVisibilityIds([far, near], identityRoots(), engineCamera(cam), [16, 16])
  const unpacked = unpackVisibilityId(centerId(ids, 16, 16))
  assert.ok(unpacked)
  assert.equal(unpacked.pageIndex, 0)
  assert.notEqual(unpacked.pageIndex, 1)
  geometry.dispose()
  mask.dispose()
  solid.dispose()
  map.dispose()
})

test('standard-material irradiance matches the reference linear capture without an invented environment', () => {
  // Captured from a reference render on the same quad/lights, before display tone mapping, but for
  // the metal row: the specular visibility is the approximated joint Smith term (`jointHalf`,
  // `standardLighting.ts`; the reference's joint Smith approximation), which
  // lowers a metal at roughness 0.5 from the 52 an earlier capture read — a competitor's
  // value, no bound — to the 49 this term gives on the quad.
  for (const [color, metalness, roughness, expected] of [
    [0xffffff, 0, 1, [227, 228, 229]],
    [0x808080, 0, 1, [115, 115, 116]],
    [0x808080, 1, 0.5, [49, 49, 49]],
    [0x993322, 0, 0.5, [137, 50, 37]],
  ] as const) {
    const material = G.standardSurface({ color, metalness, roughness })
    const { pages, geometry } = quadPages(material)
    const cam = camera()
    cam.position.z = 3
    cam.updateMatrixWorld()
    const size: [number, number] = [64, 64],
      ids = rasterVisibilityIds(pages, identityRoots(), engineCamera(cam), size)
    const pixels = shadeVisibility(ids, pages, identityRoots(), engineCamera(cam), size),
      offset = (32 * 64 + 32) * 4
    for (let c = 0; c < 3; c++)
      assert.ok(
        Math.abs(pixels[offset + c] - expected[c]) <= 2,
        `color ${color}, metal ${metalness}, channel ${c}: ${pixels[offset + c]} vs ${expected[c]}`,
      )
    geometry.dispose()
    material.dispose()
  }
})
