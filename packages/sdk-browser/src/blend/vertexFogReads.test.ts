// What a scene's surfaces make the programs hold: the fog laid per vertex only where some surface takes it so
// (`fogVertexOf`), and the translucent light volume only where it lights a layer (`translucentLightVolumeOf`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fogVertexOf, type BlendedSurface } from './pipelines.ts'
import { translucentLightVolumeOf } from '../materials/surface/blendLightSource.ts'
import { cloudVertexText } from './cloudVertexText.ts'
import { locationsOf } from './vertexLocations.fixture.ts'
import { blendShader } from './shader.ts'

const item = (surface: Record<string, unknown>, transmissive = false) =>
  ({
    surface: { lit: true, translucencyLighting: 'volume', blending: 'normal', ...surface },
    transmissive,
  }) as unknown as BlendedSurface

test('the fog is laid per vertex only where a surface takes it so', () => {
  assert.equal(fogVertexOf([item({})]), true)
  assert.equal(
    fogVertexOf([item({ fog: false }), item({ computeFogPerPixel: true }), item({ water: true })]),
    false,
  )
  assert.equal(fogVertexOf([]), false)
})

test('the volume is read only by a lit translucent or additive layer its mode and shading model light', () => {
  assert.equal(translucentLightVolumeOf([item({})]), true)
  assert.equal(translucentLightVolumeOf([item({ blending: 'additive' })]), true)
  for (const other of [
    { blending: 'alphaComposite' },
    { blending: 'alphaHoldout' },
    { blending: 'multiply' },
    { blending: 'subtractive' },
    { water: true },
    { model: 6 },
    { lit: false },
    { translucencyLighting: 'forward' },
    { shadingModel: 4 },
  ])
    assert.equal(translucentLightVolumeOf([item(other)]), false, JSON.stringify(other))
  assert.equal(
    translucentLightVolumeOf([item({}, true)]),
    false,
    'a transmissive layer keeps its lighting',
  )
})

test('a program without the vertex fog holds none of its lanes, with it one extra', () => {
  assert.equal(cloudVertexText({ clouds: false, fog: false }).extras.length, 0)
  assert.equal(cloudVertexText({ clouds: false, fog: true }).extras.length, 1)
  assert.equal(cloudVertexText({ clouds: true, fog: true }).extras.length, 2)
  assert.match(blendShader({}), /fn fogVertexed\(in:VSOut\)->bool\{return false;\}/)
  assert.equal(locationsOf(blendShader({}, { reads: { clouds: false, fog: true } }))!.length, 14)
})

test('a layer is lit by its material’s mode alone, whatever its blending mode: forward by the declared lights, a volume mode by none, and by the volume only in a normal or additive layer of a model it lights', () => {
  const lightsOf = (code: string) => /fn blendLightsOf[\s\S]*?\n}\n/.exec(code)![0]
  const plain = lightsOf(blendShader({}))
  const volume = lightsOf(blendShader({}, { translucentLightVolume: true }))
  for (const text of [plain, volume]) {
    assert.match(
      text,
      /if\(BLEND_LIGHTING==L_FORWARD&&\(translucencyLightingOf\(flags\)==TL_FORWARD\|\|modelFlag\(flags\)==6u\)\)\{return blendLights\(/,
    )
    assert.match(text, /blendLightsSet\(in,front,g,s,V\);/)
    assert.match(text, /return vec3f\(0\.0\);\n\}/)
  }
  assert.ok(
    !plain.includes('translucentLightVolumeLight'),
    'no volume code: no volume light, not forward',
  )
  assert.match(
    volume,
    /if\(BLEND_LIGHTING==L_VOLUME&&\(BLEND_MODE==\d+u\|\|BLEND_MODE==\d+u\)&&!lightlessLane\(flags\)\)\{\n\s+return translucentLightVolumeLight\(/,
  )
  // One module, the lighting program a pipeline constant: the declared lights only where it is forward, the lit path closed where unlit.
  const module = blendShader({}, { translucentLightVolume: true })
  assert.match(module, /override BLEND_LIGHTING:u32=0u;/)
  assert.match(
    module,
    /const L_FORWARD:u32=0u;\nconst L_VOLUME:u32=1u;\nconst L_LIGHTLESS:u32=2u;\nconst L_UNLIT:u32=3u;/,
  )
  assert.match(module, /if\(BLEND_LIGHTING!=L_UNLIT&&blendLit\(flags\)\)\{/)
  assert.ok(
    !blendShader({}).includes('fn blendLightingMode'),
    'no blending-mode override of the mode',
  )
})
