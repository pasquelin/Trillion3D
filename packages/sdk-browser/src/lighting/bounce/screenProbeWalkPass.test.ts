// The way's walk out of the integration's kernels (`integratePassWgsl.ts`, `integrateWgsl.ts`; #1598): the integration reads the way's
// gates alone (`spBehindCorners`) and lists the cells whose probes may lie behind a step (`spListBehind`); the walk's pass takes each listed
// unit once (`spBehindTake`, `spBehindCell`) and integrates its marked cells again with those probes left out (`spWalkBehind`). Within the
// integration the walk cost every tile's integration about half a millisecond an image where it ran for few pixels. The image is round
// 11's bit for bit: its integration, the walk within it, runs beside as it was written.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import {
  BEHIND_FINISH_POINT,
  BEHIND_POINT,
  CLASSIFIED_POINTS,
  EVERY_POINT,
  behindShader,
  integrateShader,
} from './screen/integratePassWgsl.ts'
import {
  INTEGRATE_BEHIND,
  INTEGRATE_TILE_MODE,
  SCREEN_PROBE_FLAGS,
  integrateBehindWords,
} from './screen/screenProbeLayout.ts'
import {
  integratedImage,
  ROUND_11,
  WALK_FUNCTIONS,
  type Integrated,
  type WalkRun,
} from './screenProbeWalk.fixture.ts'

const program = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)

/** The point of the screen at pixel `at` and device depth `z`: a pixel's footprint 5 cm at 10 m. */
const pointAt = (at: number[], z: number) => [(at[0]! * 0.005) / z, (at[1]! * 0.005) / z, -1 / z]
type Screen = (x: number) => number
const ramp: Screen = (x) => 10 + Math.max(0, Math.min(x, 25) - 10) / 30
/** The face alone; the face and the wheel half a metre behind it from pixel 20; the face turning away; turning across the sky; a plane at a slant. */
const SCREENS: Record<string, Screen> = {
  flat: () => 10,
  step: (x) => (x < 20 ? 10 : 10.5),
  ramp,
  holed: (x) => (x >= 15 && x < 17 ? 0 : ramp(x)),
  slant: (x) => 1 / (0.1 - 0.0015 * (x - 10)),
}
const unit = (v: number[]) => v.map((c) => c / Math.hypot(...v))
/** The face's normal, and a relief map's 25° off it. */
const NORMALS = [[0, 0, 1], unit([Math.sin(0.44), 0, Math.cos(0.44)])]
/** The pixels a probe stands at: the face's, the wheel's, others of the row and one above it. */
const AT = [[4, 8], [25, 8], [14, 8], [30, 8], [4, 2], [18, 8]]
const ATLAS = [[0, 0], [1, 0], [0, 1], [1, 1]]
const PIXEL_AT = [10, 8]
const SKY = [0, 0, 1, 1]

type Picked = { atlas: number[][]; weights: number[] }
type Case = {
  at: number[][]
  y: number[]
  weights: number[]
  estimated: boolean
  foliage: boolean
  stochastic: boolean
  moving: number[]
  mode: number
  back: boolean
}

/** The cases, drawn the same every run: weights some none and some about a 256th, probes that disagree or agree, the flags. */
let seed = 7
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const one = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!
const caseOf = (): Case => {
  const agree = random() < 0.25
  return {
    at: ATLAS.map(() => one(AT)),
    y: ATLAS.map(() => (agree ? 0.5 + 0.01 * random() : 0.01 + random())),
    weights: ATLAS.map(() => one([0, 0.003, 0.005, random(), random(), random()])),
    estimated: random() < 0.1,
    foliage: random() < 0.1,
    stochastic: random() < 0.3,
    moving: ATLAS.map(() => one([0.001, 0.05, 0.5])),
    mode: one([INTEGRATE_TILE_MODE.simple, INTEGRATE_TILE_MODE.sampled]),
    back: random() < 0.3,
  }
}

const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0)
/** The probes' index (`spIndexOf`, a grid of four) and their corner. */
const indexOf = (atlas: number[]) => atlas[0]! + 4 * atlas[1]!
const cornerOf = (atlas: number[]) => atlas[0]! + 2 * atlas[1]!

/** The integration's program with round 11's beside it, over the screen `screen`, its stubs reading the case set (`now.c`). */
function runOn(screen: Screen) {
  const z = (x: number) => (screen(x) > 0 ? 1 / screen(x) : 0)
  const point = (at: number[]) => pointAt([at[0]! + 0.5, at[1]! + 0.5], z(at[0]!))
  const now: { c?: Case } = {}
  const sp = { size: [64, 64, 16, 0], grid: [4, 4, 4, 0], mode: [0, 0, 0, 0], motion: [0.005, 10, 0.9, 0], frames: [0, 0, 0, 0] }
  const pixels = new Array(16).fill(0)
  const moving = new Array(16).fill(0)
  const run = shaderRun<WalkRun & { spIntegrateRound11: (...args: unknown[]) => Integrated }>(
    `${program}\n${ROUND_11}`,
    [...WALK_FUNCTIONS, 'spIntegrateRound11'],
    {
      sp,
      probePixels: pixels,
      probeMoving: moving,
      spPickProbes: () => ({ atlas: ATLAS, weights: [...now.c!.weights], valid: true, estimated: now.c!.estimated }),
      spJitterOffset: () => [0, 0],
      spDepthOf: () => 10,
      spProbeLuminance: (atlas: number[]) => now.c!.y[cornerOf(atlas)],
      spReadProbe: (atlas: number[]) => ({ P: point(now.c!.at[cornerOf(atlas)]!) }),
      // What the probes give is told by every weight they are read at: a probe left out, or weighed again, shows.
      spDiffuse: (picked: Picked) => [dot(picked.weights, now.c!.y), picked.weights[0], picked.weights[1]! + 0.5 * picked.weights[3]!],
      spRoughSpecular: (_pixel: unknown, _s: unknown, picked: Picked) => [picked.weights[2], picked.weights[3], 0.25],
      spPickedIrradiance: (picked: Picked) => [picked.weights[1], 0.1, picked.weights[0]],
      blueNoiseScalar: () => 0.37,
      hizOpaqueDepth: (texel: number[]) => z(texel[0]!),
      worldAt: pointAt,
    },
  )
  /** The case `c` set for the pixel of normal `N`: round 11's light, and the two passes'. */
  return (c: Case, N: number[]) => {
    now.c = c
    sp.mode[2] = c.stochastic ? SCREEN_PROBE_FLAGS.stochastic : 0
    ATLAS.forEach((atlas, k) => {
      pixels[indexOf(atlas)] = c.at[k]![0]! | (c.at[k]![1]! << 16)
      moving[indexOf(atlas)] = c.moving[k]
    })
    const s = { lit: true, P: point(PIXEL_AT), N, z: z(10), hair: false, foliage: c.foliage, backface: false }
    const was = run.spIntegrateRound11(PIXEL_AT, PIXEL_AT, s, c.mode, c.back, SKY)
    return { was, now: integratedImage(run, PIXEL_AT, PIXEL_AT, s, c.mode, c.back, SKY) }
  }
}

const words = (read: Integrated) => [read.light, read.rough, read.back, read.noise]

test('the integration and the walk’s pass give every pixel round 11’s light, bit for bit: listed, walked or neither', () => {
  const seen = { unlisted: 0, kept: 0, left: 0 }
  for (const [name, screen] of Object.entries(SCREENS)) {
    const pixelOf = runOn(screen)
    for (const N of NORMALS)
      for (let k = 0; k < 60; k++) {
        const c = caseOf()
        const { was, now } = pixelOf(c, N)
        assert.deepEqual(words(now.integrated), words(was), `${name}, normal ${N}, case ${JSON.stringify(c)}`)
        seen[now.left ? 'left' : now.listed ? 'kept' : 'unlisted']++
      }
  }
  // Every way the two passes part: a pixel not listed, one listed whose walk keeps its probes, one the walk's pass writes again.
  assert.ok(seen.unlisted > 0 && seen.kept > 0 && seen.left > 0, JSON.stringify(seen))
})

/** The functions the WGSL `code` reaches from its function `entry`, and the text of each after its name, comments left out. */
function reach(code: string, entry: string) {
  const text = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const heads = [...text.matchAll(/\bfn (\w+)\(/g)]
  const bodies = new Map(
    heads.map((head, k): [string, string] => [
      head[1]!,
      text.slice(head.index! + head[0].length, heads[k + 1]?.index),
    ]),
  )
  const reached = new Set([entry])
  const queue = [entry]
  while (queue.length)
    for (const [, name] of bodies.get(queue.pop()!)!.matchAll(/\b(\w+)\(/g))
      if (bodies.has(name!) && !reached.has(name!)) {
        reached.add(name!)
        queue.push(name!)
      }
  return { reached, bodies }
}

test('the integration’s kernels hold no walk but the lone probe’s, as before: the walk’s pass holds the way’s', () => {
  const every = integrateShader(1, 1, 0, [4, 2], false, false, 1, false)
  const programs: [string, string][] = [
    ...CLASSIFIED_POINTS.map((point): [string, string] => [program, point]),
    [every, EVERY_POINT],
  ]
  for (const [code, point] of programs) {
    const { reached, bodies } = reach(code, point)
    assert.ok(reached.has('spBehindCorners') && reached.has('spListBehind'), `${point}: the gates and the list`)
    for (const name of ['spLeaveBehind', 'spWalkBehind', 'spIntegrateWalkCell'])
      assert.ok(!reached.has(name), `${point} reaches ${name}`)
    // The one walk the integration keeps is the lone probe's (`spProbeOnSurface`, round 5), which the site's integration holds as well.
    const walkers = [...reached].filter((name) => /\bspOnSurfaceOnScreen\(/.test(bodies.get(name)!))
    assert.deepEqual(walkers, ['spProbeOnSurface'], point)
  }
  const walk = reach(program, BEHIND_POINT).reached
  for (const name of ['spWalkBehind', 'spLeaveBehind', 'spOnSurfaceOnScreen', 'spIntegratePicked'])
    assert.ok(walk.has(name), `the walk's pass reaches ${name}`)
  assert.ok(!walk.has('spListBehind'), 'the walk’s pass lists nothing')
})

/** The list of the integration of reduction `integrate` over an image of `width` × `height`: the integration's marks, the finish, and the walk's pass's take of every unit. */
function listOf(integrate: number, width: number, height: number) {
  const behind = new Array(integrateBehindWords({ width, height }, integrate)).fill(0)
  const args = [0, 0, 0, 0]
  const walked: number[][] = []
  const run = shaderRun<{
    spListBehind: (cell: number[], mode: number) => void
    spBehindTake: (index: number) => void
    spBehindCell: (lane: number) => void
  }>(integrateShader(1, integrate, 0, [4, 2], false, false, 1, true), ['spListBehind', 'spBehindTake', 'spBehindCell'], {
    sp: { size: [width, height, 16, 0], frames: [0, 0, 0, 0] },
    behind,
    spBehindTaken: [0, 0, 0],
    spIntegrateWalkCell: (cell: number[], mode: number) => void walked.push([cell[0]!, cell[1]!, mode]),
  })
  const finish = shaderRun<{ behindFinish: () => void }>(behindShader(), [BEHIND_FINISH_POINT], {
    behind,
    behindArgs: args,
  })
  const lanes = Math.min(32, (8 / integrate) ** 2)
  /** The cells `cells` (`x, y, mode`) listed, the list finished, and the walk's pass dispatched as its arguments say, a row past them. */
  const pass = (cells: number[][]) => {
    walked.length = 0
    for (const [x, y, mode] of cells) run.spListBehind([x!, y!], mode!)
    const units = behind[INTEGRATE_BEHIND.filling]
    finish.behindFinish()
    for (let index = 0; index < args[0]! * args[1]! + 2; index++) {
      run.spBehindTake(index)
      for (let lane = 0; lane < lanes; lane++) run.spBehindCell(lane)
    }
    return { units, walked: [...walked] }
  }
  return { pass, behind, args, finish }
}

const sorted = (cells: number[][]) => [...cells].sort((a, b) => a[1]! - b[1]! || a[0]! - b[0]! || a[2]! - b[2]!)

test('the walk’s pass takes every cell the integration listed once, with its tile’s mode, and leaves the list empty for the next', () => {
  for (const integrate of [1, 2]) {
    const side = 8 / integrate
    const { pass, behind, args } = listOf(integrate, 40, 20)
    // Cells of a tile's two halves, two of one unit, an edge tile's, each tile in its own mode; at the reduction two the cells' grid is half.
    const first = [
      [0, 0, 1],
      [3, 0, 1],
      [2, side - 1, 1],
      [side, 1, 0],
      [Math.floor(40 / integrate) - 1, Math.floor(20 / integrate) - 1, 2],
    ]
    const { units, walked } = pass(first)
    assert.deepEqual(sorted(walked), sorted(first), `reduction ${integrate}`)
    // A unit is listed once, by the cell that marks it first: the two cells of row 0 share one.
    assert.equal(units, integrate === 1 ? 4 : 3, `reduction ${integrate}`)
    assert.deepEqual(args.slice(0, 3), [units, 1, 1])
    assert.equal(behind[INTEGRATE_BEHIND.filling], 0, 'the next list starts empty')
    const marks = (behind.length - INTEGRATE_BEHIND.marks) / 2
    assert.ok(
      behind.slice(INTEGRATE_BEHIND.marks, INTEGRATE_BEHIND.marks + marks).every((word) => word === 0),
      'the marks cleared',
    )
    // The next closure's list: its own cells alone, none of the first's again.
    const next = [[1, 1, 2]]
    assert.deepEqual(pass(next).walked, next)
    assert.deepEqual(pass([]).walked, [], 'an image that lists none walks none')
  }
})

test('the walk’s arguments: a workgroup a unit, in rows of the most a dispatch holds along an axis', () => {
  const { behind, args, finish } = listOf(1, 8, 8)
  behind[INTEGRATE_BEHIND.filling] = 70000
  finish.behindFinish()
  assert.deepEqual(args.slice(0, 3), [65535, 2, 1])
  assert.equal(behind[INTEGRATE_BEHIND.taken], 70000)
  behind[INTEGRATE_BEHIND.filling] = 0
  finish.behindFinish()
  assert.deepEqual(args.slice(0, 3), [0, 1, 1], 'none listed: no workgroup')
})
