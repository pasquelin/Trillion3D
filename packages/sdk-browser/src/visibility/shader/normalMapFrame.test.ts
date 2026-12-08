// Every pass that bends a material's map of tangent-space normals bends it in the frame of the
// coordinate its texels lie in, its UV transform included (`dataMapFrame`, `mapFrameWgsl.ts`): the
// opaque resolve and the path tracer's hits, which run its text, the blend pass, and the clear
// coat's own map, on stored tangents as on a frame rebuilt from the triangle.
import test from 'node:test'
import assert from 'node:assert/strict'
import { assertNear } from '../../../../../tests/kit/assert/near.ts'
import { SHADE_SHADER } from './shadeWgsl.ts'
import { PHYSICAL_RESOLVE_WGSL } from './physicalWgsl.ts'
import { shadeHitProgram } from '../../modules/pathTracing/kit.fixture.ts'
import { BLEND_SHADER } from '../../gpu/core/shaderTexts.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { SAMPLE_TRANSFORMED } from '../../materials/texture/sampling.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { COTANGENT_FRAME_WGSL } from '../../geometry/cluster/cotangentFrameWgsl.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'

/** The block a text opens with `head`, its last one: braces counted. */
function lastBlock(text: string, head: string) {
  const start = text.lastIndexOf(head)
  assert.ok(start >= 0, `${head} is in the text`)
  let depth = 0
  for (let i = start + head.length - 1; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1)
  }
  throw new Error(`${head} is not closed`)
}

test('the resolve, the path tracer and the blend pass bend the base normal map in its map frame', () => {
  // A rebuilt frame turned to the side the screen sees: the triangle's winding in the resolve,
  // framebuffer y running down in the blend; a stored frame as it is.
  const resolve = [
    'if(HAS_NORMAL_MAP){',
    'dataMapFrame(m.normalIndex,HAS_SAMPLING,',
    'let turn=select(screenFace,1.0,HAS_TANGENT);',
  ] as const
  const passes = [
    ['resolve', SHADE_SHADER, ...resolve],
    ['path tracer', shadeHitProgram(), ...resolve],
    [
      'blend',
      BLEND_SHADER,
      'if(in.maps.z!=0u){',
      'dataMapFrame(in.maps.z,sampled,',
      'let turn=select(-1.0,1.0,stored);',
    ],
  ] as const
  for (const [pass, text, head, frame, turn] of passes) {
    const block = lastBlock(text, head)
    assert.ok(block.includes(frame), `${pass}: the frame of the map's own read`)
    assert.ok(block.includes(turn), `${pass}: a rebuilt frame turned to the screen's side`)
    assert.match(block, /N=bendNormal\(N,frame\.T\*turn,frame\.B\*turn,flip,mapN\);/, pass)
    assert.doesNotMatch(block, /cotangentFrame\(/, `${pass}: no frame beside the map's`)
  }
  // The clear coat's map, in every pass that reads lobes.
  assert.match(
    wgslSource(PHYSICAL_RESOLVE_WGSL),
    /frame=dataMapFrame\(r\.maps\[3\],HAS_SAMPLING,coatBase,e1,e2,c\.d1,c\.d2,tangents,stored\);/,
  )
})

const COAT_SLOT = 5
/** A quarter turn, offset: the coat map's transform. */
const QUARTER = [
  [0, 1],
  [-1, 0],
  [0.25, 0.5],
]
/** A coat, its map on the first UV set; an anisotropy strength where a test writes one. */
const record = {
  lobes: [0, 0, 1, 0.5],
  coatNormalScale: [1, 1, 1],
  channels: 0,
  law: 0,
  sheen: [0, 0, 0, 0],
  maps: [0, 0, 0, COAT_SLOT, 0, 0, 0],
  specular: -1,
}
/** The coat map's texel: it leans toward its own +u, (0.6, 0, 0.8) stored as unsigned. */
const TOWARD_U = [0.8, 0.5, 0.9, 1]
let coatTexel = TOWARD_U
const probe = wgslBlock('coatFrameProbe', [PHYSICAL_RESOLVE_WGSL, COTANGENT_FRAME_WGSL], '')
const { physicalValues } = shaderRun<{
  physicalValues: (...args: unknown[]) => { coatN: number[] }
}>(probe, ['physicalValues'], {
  physicalRecord: record,
  physicalTangent: [0, 0, 0],
  // The deltas along the edges the test passes: v along the first, u along the second.
  physicalCoords: [{ uv: [0, 0], ddx: [1, 0], ddy: [0, 1], d1: [0, 1], d2: [1, 0] }],
  uni: { coatLayerNormal: 1 },
  ROUGHNESS_FLOOR: 0.045,
  HAS_SAMPLING: true,
  dataSample: () => coatTexel,
  dataSlot: (slot: number) => ({ sampling: slot === COAT_SLOT ? SAMPLE_TRANSFORMED : 0 }),
  dataUvTransform: () => QUARTER,
})

test('a clear coat map turned a quarter bends the coat toward its own +u, on stored tangents too', () => {
  // A floor, u along x and v along y, its triangle wound clockwise seen from above (the screen
  // sees its back: side −1); its stored tangents as glTF stores them (bitangent along −v). The
  // map's +u runs along −y: the coat normal leans there, where it leaned toward +x before. With
  // an anisotropy on the same set and normal, the anisotropy's frame serves untransformed only.
  const floor = { T: [1, 0, 0], B: [0, -1, 0] }
  const up = [0, 0, 1]
  for (const [stored, strength] of [
    [true, 0],
    [false, 0],
    [false, 0.5],
  ] as const) {
    record.lobes[0] = strength
    const { coatN } = physicalValues(up, up, [0, 1, 0], [1, 0, 0], -1, 1, floor, stored)
    coatN.forEach((x, i) =>
      assert.ok(Math.abs(x - [0, -0.6, 0.8][i]!) < 1e-9, `stored ${stored}, ${strength}: ${coatN}`),
    )
  }
})

test('the clear coat map takes the second factor of the frame it is bent in, as the base map does', () => {
  // The texel leans toward its own +v, (0, 0.6, 0.8): turning the second factor of the frame the
  // coat is bent in mirrors its lean, turning the other frame's changes nothing.
  const floor = { T: [1, 0, 0], B: [0, -1, 0] }
  const up = [0, 0, 1]
  coatTexel = [0.5, 0.8, 0.9, 1]
  record.lobes[0] = 0
  const coatOf = (stored: boolean, scales: number[]) => {
    record.coatNormalScale = scales
    return physicalValues(up, up, [0, 1, 0], [1, 0, 0], -1, 1, floor, stored).coatN
  }
  try {
    for (const stored of [true, false]) {
      const [x, y, z] = coatOf(stored, [1, 1, 1])
      assert.ok(Math.hypot(x!, y!) > 0.5, 'the coat leans')
      const own = stored ? [1, 1, -1] : [1, -1, 1]
      const other = stored ? [1, -1, 1] : [1, 1, -1]
      assertNear(
        coatOf(stored, own),
        [-x!, -y!, z!],
        1e-9,
        `stored ${stored}: its own factor turned`,
      )
      assertNear(
        coatOf(stored, other),
        [x!, y!, z!],
        1e-9,
        `stored ${stored}: the other frame's turned`,
      )
    }
  } finally {
    coatTexel = TOWARD_U
    record.coatNormalScale = [1, 1, 1]
  }
})
