// The nearest velocity reads its 3×3s from the workgroup's tile (`velocityTileWgsl`): each texel of
// the tile and of its ring loaded once and, with the reprojection field, its motion made once,
// where each texel loaded nine depths and eleven words of the velocity stage and made nine camera
// motions; and it gathers its occluders in the workgroup's window first (`occluderWindowWgsl`),
// given to the buffer once a texel, where each texel made its four atomics on the buffer — and
// every word it writes is the one the direct reads and scatter wrote, bit for bit: the closest
// depth, the marks, the field's jacobian and boundary and the occluders. The pass runs in
// JavaScript from the shipped text over an image of 13 × 11 render texels, four workgroups, the
// right and bottom ones cut by the image's edge, a near block standing across a workgroup's border
// and moving by itself five pixels an image — its last place past its workgroup's window —, under a
// camera whose motion follows the depth.
// Mutants, each red here: the tile without its ring (`tileOrigin` the workgroup's first texel);
// the window never given to the buffer, or a word past it dropped; the tile's reads and the scatter
// made direct is the direct version itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'
import { SURFACE_VELOCITY_WGSL } from './surfaceVelocityWgsl.ts'
import { PIXEL_ANIMATED, TEXEL_TILE } from './velocityWgsl.ts'
import { occluderWindowSide } from './occluderWindowWgsl.ts'

type Texel = number[]
const WIDTH = 13,
  HEIGHT = 11

const { encodeOwnVector, withDepthStep } = shaderRun<{
  encodeOwnVector: (v: number[], own: boolean) => number
  withDepthStep: (flags: number, step: number) => number
}>(SURFACE_VELOCITY_WGSL, ['encodeOwnVector', 'withDepthStep'], {})

/** The near block, across the border of the first and second workgroups across. */
const inBlock = (x: number, y: number) => x >= 6 && x <= 9 && y >= 5 && y <= 8
/** The depth (reversed: nearer is greater) of texel (x, y): two slopes, a step between them at
 *  column 4, and the block. */
const depthAt = (x: number, y: number) =>
  inBlock(x, y) ? 0.9 : (x < 4 ? 0.6 : 0.2 + 0.015 * x) + 0.01 * y
/** The velocity stage's two words: the block moves by itself, a pixel of it animates. */
const wordsAt = (x: number, y: number) => [
  encodeOwnVector(inBlock(x, y) ? [-0.8, 0.3] : [0, 0], inBlock(x, y)),
  withDepthStep(x === 7 && y === 6 ? PIXEL_ANIMATED : 0, inBlock(x, y) ? 0.01 : 0),
]

/** A texture of the image, its texels `fill(x, y)`: a load held to the image and a store. */
function image<T extends Texel | number>(fill: (x: number, y: number) => T) {
  const texels: T[] = Array.from({ length: WIDTH * HEIGHT }, (_, i) =>
    fill(i % WIDTH, Math.floor(i / WIDTH)),
  )
  const at = ([x, y]: number[]) =>
    texels[Math.min(Math.max(y, 0), HEIGHT - 1) * WIDTH + Math.min(Math.max(x, 0), WIDTH - 1)]
  return {
    texels,
    size: [WIDTH, HEIGHT],
    load: (p: number[]) => at(p),
    store: (p: number[], value: Texel) => void (texels[p[1] * WIDTH + p[0]] = [...value] as T),
  }
}

/** The camera: still points carried by `(−0.1 z, −0.05 z)`, so the motion follows the depth. */
const VIEW = new Proxy<Record<string, unknown>>(
  {
    prevViewProj: builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0.1, 0.05, 1, 0, 0, 0, 0, 1),
    invViewProj: builtins.mat4x4f(...IDENTITY_MATRIX4),
    prevInvViewProj: builtins.mat4x4f(...IDENTITY_MATRIX4),
    render: [WIDTH, HEIGHT, 1 / WIDTH, 1 / HEIGHT],
    depth: [0, 1, 1, 0],
    radius: [0.001, 0, 1, 0],
    fraction: [0, 0, 0.01, 1],
  },
  { get: (fields, name: string) => fields[name] ?? [0, 0, 0, 0] },
)

type Pass = {
  loadTile: (wg: number[], lane: number) => void
  nearestVelocity: (gid: number[], wg: number[], lane: number) => void
}
type Flush = {
  loadTile: (wg: number[], lane: number) => void
  placeOccluderWindow: () => void
  flushOccluders: (lane: number) => void
}

/** One image of `program`: every word it wrote, and whether a workgroup's window held a word.
 *  Each workgroup's lanes load its tile first, as its barrier holds them, then run to the window's
 *  flush, then flush it, as its barrier holds them. */
function run(program: string) {
  const out = {
    closest: image(() => [0, 0, 0, 0]),
    marks: image(() => [0, 0, 0, 0]),
    jacobian: image(() => [0, 0, 0, 0]),
    boundary: image(() => [0, 0, 0, 0]),
  }
  const occluders = new Array<number>(WIDTH * HEIGHT).fill(0)
  const windowWords = new Array<number>(occluderWindowSide(TEXEL_TILE) ** 2).fill(0)
  const scope = {
    view: VIEW,
    depth: image(depthAt),
    vectors: image((x, y) => [...wordsAt(x, y), 0, 0]),
    responsive: image(() => [0, 0, 0, 0]),
    closestOut: out.closest,
    marksOut: out.marks,
    jacobianOut: out.jacobian,
    boundaryOut: out.boundary,
    occluders,
    tileDepth: [],
    tileWord: [],
    tileMotion: [],
    tileOrigin: [0, 0],
    occluderWindow: windowWords,
    windowOrigin: [0, 0],
    workgroupBarrier: () => {},
  }
  const { loadTile, nearestVelocity } = shaderRun<Pass>(program, ['loadTile', 'nearestVelocity'], {
    ...scope,
    flushOccluders: () => {},
  })
  const flush = shaderRun<Flush>(
    program,
    ['loadTile', 'placeOccluderWindow', 'flushOccluders'],
    scope,
  )
  const lanes = TEXEL_TILE * TEXEL_TILE
  let windowed = false
  for (let wy = 0; wy < Math.ceil(HEIGHT / TEXEL_TILE); wy++)
    for (let wx = 0; wx < Math.ceil(WIDTH / TEXEL_TILE); wx++) {
      const wg = [wx, wy, 0]
      windowWords.fill(0)
      for (let lane = 0; lane < lanes; lane++) loadTile(wg, lane)
      for (let lane = 0; lane < lanes; lane++) {
        const x = wx * TEXEL_TILE + (lane % TEXEL_TILE),
          y = wy * TEXEL_TILE + Math.floor(lane / TEXEL_TILE)
        nearestVelocity([x, y, 0], wg, lane)
      }
      windowed ||= windowWords.some((word) => word !== 0)
      for (let lane = 0; lane < lanes; lane++) {
        flush.loadTile(wg, lane)
        flush.placeOccluderWindow()
        flush.flushOccluders(lane)
      }
    }
  return {
    closest: out.closest.texels,
    marks: out.marks.texels,
    jacobian: out.jacobian.texels,
    boundary: out.boundary.texels,
    occluders,
    windowed,
  }
}

const SHIPPED = wgslSource(velocityShader())
/** The text of the shipped program with `from` replaced, which must be in it. */
const replaced = (from: string, to: string) => {
  assert.ok(SHIPPED.includes(from), from)
  return SHIPPED.replace(from, to)
}
/** The nearest velocity as it read before the tile: each texel its 3×3 itself. */
const DIRECT = [
  [
    'fn tileDepthAt(c:vec2i)->f32{return tileDepth[tileSlot(c)];}',
    'fn tileDepthAt(c:vec2i)->f32{return textureLoad(depth,clampTexel(c),0);}',
  ],
  [
    'fn tileWordAt(c:vec2i)->vec2u{return tileWord[tileSlot(c)];}',
    'fn tileWordAt(c:vec2i)->vec2u{return textureLoad(vectors,clampTexel(c),0).rg;}',
  ],
  [
    /fn scatterWord\(at:vec2i,index:u32,word:u32\)\{[^}]*\}[^}]*\}\n\}/.exec(SHIPPED)![0],
    'fn scatterWord(at:vec2i,index:u32,word:u32){atomicMax(&occluders[index],word);}',
  ],
  [
    'fn tileMotionAt(c:vec2i)->vec2f{return tileMotion[tileSlot(c)];}',
    'fn tileMotionAt(c:vec2i)->vec2f{let n=clampTexel(c);let word=textureLoad(vectors,n,0).r;return pixelVelocity(select(cameraOnlyMotion(screenOfTexel(n),textureLoad(depth,n,0)),decodeVector(word),hasOwnMotion(word)));}',
  ],
].reduce((text, [from, to]) => {
  assert.ok(text.includes(from), from)
  return text.replace(from, to)
}, SHIPPED)

test("the tile's reads and the window's scatter are the direct ones, every word the pass writes the same bit for bit", () => {
  const { windowed, ...shipped } = run(SHIPPED)
  const { windowed: none, ...direct } = run(DIRECT)
  assert.deepEqual(shipped, direct)
  assert.ok(windowed && !none, 'the window holds words the direct scatter does not')
  // The scene asks what the tile holds: a dilation across the workgroups' border, a jacobian, a
  // boundary browsed and occluders scattered.
  assert.ok(
    shipped.marks.some((m) => (m[0] & 0x80) !== 0),
    'a texel takes a neighbour',
  )
  assert.ok(new Set(shipped.jacobian.map((j) => j[0])).size > 1, 'the jacobian varies')
  assert.ok(new Set(shipped.boundary.map((b) => b[0])).size > 1, 'a boundary is browsed')
  assert.ok(
    shipped.occluders.some((w) => w !== 0),
    'occluders are scattered',
  )
})

test('the window given to the buffer and the words past it both reach it', () => {
  const shipped = run(SHIPPED).occluders
  // The window's words never given to the buffer: they are lost.
  const unflushed = replaced('{atomicMax(&occluders[u32(at.y)*u32(size.x)+u32(at.x)],word);}', '{}')
  assert.notDeepEqual(run(unflushed).occluders, shipped)
  // The block's last place lies past its workgroup's window: its words go to the buffer at once.
  const unscattered = replaced('else{atomicMax(&occluders[index],word);}', 'else{}')
  assert.notDeepEqual(run(unscattered).occluders, shipped)
})

test('a tile without its ring reads its neighbours wrong', () => {
  const ringless = replaced(`*${TEXEL_TILE}-vec2i(1);`, `*${TEXEL_TILE}-vec2i(0);`)
  // Its first texels read places before the tile: wrong words, or none at all.
  let same: boolean
  try {
    same = isDeepStrictEqual(run(ringless), run(SHIPPED))
  } catch {
    same = false
  }
  assert.equal(same, false)
})
