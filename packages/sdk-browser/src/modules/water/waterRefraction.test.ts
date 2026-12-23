// Where thin water shows what lies behind it: the shipped volume run over the uniforms the engine writes of a camera above a
// flat bed, whose depth the copy holds. The bed is read where the ray bent by the water meets it, worked out here from the
// angles alone (Snell's law), at every display size, render scale, downsample of the copy and projection.
import test from 'node:test'
import assert from 'node:assert/strict'
import { engineCameraAt, type EngineCamera } from '../../camera/engineCamera.ts'
import { writeDepthRow } from '../../camera/depthRow.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { writeWaterParams } from './passes/waterGroups.ts'
import { WATER_AT, WATER_PARAMS_WORDS } from './waterLayout.ts'
import { WATER_VOLUME_WGSL } from './waterVolumeWgsl.ts'

/** The water's index, and the camera's height over its surface, which lies at height zero. */
const IOR = 1.33,
  EYE = 4
/** The shift the gather's place takes, in texels of the copy. */
const SHIFT = 0.5 / 256
type Vec = readonly number[]
const dot = (a: Vec, b: Vec) => a.reduce((sum, value, i) => sum + value * b[i]!, 0)
const along = (from: Vec, by: Vec, t: number) => from.map((value, i) => value + by[i]! * t)
const unit = (v: Vec) => v.map((c) => c / Math.sqrt(dot(v, v)))

interface Shot {
  depth: number
  /** How far down the camera looks, in degrees. */
  pitch: number
  ior?: number
  /** How far the normal leans to the image's right, in degrees. */
  lean?: number
  display?: readonly [number, number]
  scale?: number
  factor?: number
  flat?: boolean
  /** The place of the pixel in the image. */
  at?: Vec
  /** A nearer object over the whole copy but the pixel itself. */
  hidden?: boolean
}

/** The camera of `shot`: over the origin, turned down by its pitch, a perspective or an orthographic view. */
function cameraOf({ pitch, display = [640, 360], flat }: Shot): EngineCamera {
  const [cos, sin] = [Math.cos(pitch * DEG2RAD), Math.sin(pitch * DEG2RAD)]
  // The columns: right, up, back, the place.
  const world = [1, 0, 0, 0, 0, cos, -sin, 0, 0, sin, cos, 0, 0, EYE, 0, 1]
  const aspect = display[0] / display[1],
    box = { left: -2 * aspect, right: 2 * aspect, top: 2, bottom: -2 }
  const optics = { fov: 50, aspect, near: 0.1, far: 100, zoom: 1 }
  return engineCameraAt(world, { ...optics, orthographic: flat ? box : null })
}

/** The place of the image the world point `point` falls on, as a fraction of it. */
function placeOf(point: Vec) {
  const [x, y, , w] = [0, 1, 2, 3].map((row) =>
    [...point, 1].reduce((sum, value, i) => sum + value * viewProj[i * 4 + row]!, 0),
  )
  return [0.5 + x! / w! / 2, 0.5 - y! / w! / 2]
}

/** What the volume makes of `shot`: the pixels of the display the bed is read from its place without the water by, those
 *  Snell's law gives, and the water's path in centimetres with that of the law. */
function seen(shot: Shot) {
  const { depth, ior = IOR, lean = 0, display = [640, 360], scale = 1, factor = 1 } = shot,
    camera = cameraOf(shot),
    at = shot.at ?? [0.5, 0.5]
  viewProj.set(camera.viewProjection)
  const size = display.map((side) => side * scale) as [number, number],
    copy = size.map((side) => ceilDiv(side, factor))
  const paramWords = new Float32Array(WATER_PARAMS_WORDS)
  const targets = {
    ...{ paramWords, paramInts: new Uint32Array(paramWords.buffer), factor },
    ...{ sceneColor: { width: copy[0], height: copy[1] }, params: {}, watch: { moved: false } },
    ...{ written: true, separate: false, masked: false },
  }
  const rt = { run: { gate: { cam: camera } }, gpu: { targetSize: size, displaySize: display } }
  const device = { queue: { writeBuffer: () => {} } }
  const sun = { layer: 0, projected: false }
  writeWaterParams(rt as never, device as never, targets as never, {} as never, false, sun)
  const word = (from: number, count: number) => [...paramWords.subarray(from, from + count)]
  const row = new Float32Array(4)
  writeDepthRow(row, 0, viewProj)

  // The ray of the image's place `uv`, and where it meets the height `y`.
  const { world, projection, eye } = camera
  const axis = (column: number) => [...world.subarray(column * 4, column * 4 + 3)]
  const rayOf = (uv: Vec) => {
    const [x, y] = [(uv[0]! * 2 - 1) / projection[0]!, (1 - uv[1]! * 2) / projection[5]!],
      across = along(along([0, 0, 0], axis(0), x), axis(1), y),
      back = axis(2)
    return shot.flat
      ? { from: along([...eye], across, 1), by: back.map((c) => -c) }
      : { from: [...eye], by: unit(along(across, back, -1)) }
  }
  const meets = (uv: Vec, y: number) => {
    const { from, by } = rayOf(uv)
    return along(from, by, (y - from[1]!) / by[1]!)
  }
  const depthOf = (point: Vec) => dot([...row], [...point, 1])
  const P = meets(at, 0),
    toEye = rayOf(at).by.map((c) => -c),
    N = [Math.sin(lean * DEG2RAD), Math.cos(lean * DEG2RAD), 0]

  // The surface's depth across the pixel, as the fragment's derivatives give it.
  const slope = maxOf(
    [0, 1].map((axis) => {
      const beside = at.map((c, i) => c + (i === axis ? 1 / size[i]! : 0))
      return Math.abs(depthOf(meets(beside, 0)) - depthOf(P))
    }),
  )
  const places: number[][] = [],
    waterDepth = {}
  const { waterVolume } = shaderRun<{ waterVolume: (...args: unknown[]) => { depth: number } }>(
    WATER_VOLUME_WGSL,
    ['waterVolume'],
    {
      uni: {
        viewProj: new Mat([...viewProj]),
        clipW: [3, 7, 11, 15].map((i) => viewProj[i]!),
        viewRight: [...axis(0), projection[0]! * display[0]],
        viewUp: [...axis(1), projection[5]! * display[1]],
        viewport: size,
        preExposure: 1,
      },
      water: {
        inverseViewProjection: new Mat(word(WATER_AT.inverseViewProjection, 16)),
        depthRow: word(WATER_AT.depthRow, 4),
        scene: word(WATER_AT.scene, 4),
        bounds: word(WATER_AT.bounds, 4),
        modes: [0, 0, 0, factor],
      },
      ...{ waterDepth, waterColor: {}, waterMask: {}, waterPoint: null },
      textureGather: (_: number, from: object, __: unknown, uv: number[]) => {
        if (from !== waterDepth) return [1, 1, 1, 1]
        places.push(uv)
        if (shot.hidden && places.length > 1) return Array(4).fill(depthOf(P) - 1)
        const [x, y] = uv.map((c, i) => Math.floor(c * copy[i]! - 0.5)) as [number, number]
        return [
          [x, y + 1],
          [x + 1, y + 1],
          [x + 1, y],
          [x, y],
        ].map((texel) =>
          depthOf(
            meets(
              texel.map((c, i) => ((c + 0.5) * factor) / size[i]!),
              -depth,
            ),
          ),
        )
      },
    },
  )
  const none = [0, 0, 0],
    light = { illuminance: none, toward: N, shadow: 1, color: none },
    pixel = { position: [...at.map((c, i) => c * size[i]!), 0.5, 1], view: P }
  const out = waterVolume(
    ...[pixel, depthOf(P), slope, N, toEye, 0.5, ior],
    ...[none, none, 0, [1, 1, 1], light, none, none, 1, false],
  )
  const scene = word(WATER_AT.scene, 4)
  const read = places[1]!.map((c, i) => (c / scene[2 + i]! - SHIFT) / scene[i]!)

  // Snell's law by angles: in the plane of the eye's ray and the normal, the angle to the normal shrinks.
  const cosine = dot(toEye, N),
    side = along(N, toEye, -1 / Math.max(cosine, 1e-9)).map((c) => c * cosine),
    lies = Math.sqrt(dot(side, side)),
    refracted = Math.asin(Math.sin(Math.acos(Math.min(cosine, 1))) / ior)
  const ray = along(
    N.map((c) => -c * Math.cos(refracted)),
    side,
    lies > 1e-9 ? Math.sin(refracted) / lies : 0,
  )
  const length = -depth / ray[1]!,
    want = placeOf(along(P, ray, length))
  const pixels = (uv: Vec) => uv.map((c, i) => (c - at[i]!) * display[i]!)
  return { got: pixels(read), want: pixels(want), path: out.depth, length: length * 100 }
}

/** Holds the bed read in `shot` to Snell's law, by half a pixel of the display; returns where it is read. */
function holds(shot: Shot) {
  const { got, want, path, length } = seen(shot),
    said = JSON.stringify(shot)
  const off = Math.hypot(got[0]! - want[0]!, got[1]! - want[1]!)
  assert.ok(off < 0.5, `read ${got} pixels away, not ${want}: ${said}`)
  assert.ok(Math.abs(path / length - 1) < 0.01, `a path of ${path} cm, not ${length}: ${said}`)
  return got
}

for (const flat of [false, true])
  test(`still water shows its bed where Snell's law bends it, ${flat ? 'orthographic' : 'perspective'}`, () => {
    for (const depth of [0.5, 2])
      for (const pitch of [35, 60])
        for (const at of [
          [0.5, 0.5],
          [0.7, 0.6],
        ]) {
          const [, down] = holds({ depth, pitch, flat, at })
          assert.ok(down! > 4, `the bed is raised toward the eye, read ${down} pixels lower`)
        }
  })

test('the bed is read at the same place of the image at both display sizes, both scales and both downsamples', () => {
  for (const at of [
    [0.5, 0.5],
    [0.6, 0.55],
  ])
    for (const display of [
      [640, 360],
      [1920, 1080],
    ] as const)
      for (const scale of [1, 0.5])
        for (const factor of [1, 2]) {
          const shot: Shot = { depth: 0.5, pitch: 45, at },
            whole = holds(shot),
            got = holds({ ...shot, display, scale, factor })
          got.forEach((c, i) =>
            assert.ok(Math.abs(c / display[i]! - whole[i]! / [640, 360][i]!) * display[i]! < 0.5),
          )
        }
})

test('a normal that leans as on a wave moves the bed by pixels, the other way', () => {
  for (const lean of [10, -10]) {
    const [across] = holds({ depth: 0.5, pitch: 90, lean, display: [1920, 1080] })
    assert.ok(Math.abs(across!) > 4, `${across} pixels`)
    assert.equal(Math.sign(across!), -Math.sign(lean))
  }
})

test('the bed moves as far as the water is deep, and not at all at the shore', () => {
  const down = [0.4, 0.2, 0.1, 0.05].map((depth) => holds({ depth, pitch: 45 })[1]!)
  for (let i = 1; i < down.length; i++) assert.ok(Math.abs(down[i - 1]! / down[i]! - 2) < 0.15)
  assert.ok(Math.abs(seen({ depth: 1e-3, pitch: 45 }).got[1]!) < 0.1)
  assert.ok(Math.abs(seen({ depth: 0, pitch: 45 }).got[1]!) < 1e-3)
})

test('an index of one reads the bed where it stands without the water', () => {
  for (const flat of [false, true])
    for (const lean of [0, 10])
      for (const at of [
        [0.5, 0.5],
        [0.8, 0.3],
      ])
        for (const c of seen({ depth: 2, pitch: 45, ior: 1, lean, at, flat }).got)
          assert.ok(Math.abs(c) < 1e-3, `${c} pixels`)
})

test('a ray that grazes the water stays bounded, and an object before the water leaves the read at the pixel', () => {
  for (const lean of [0, 60, -60, 85]) {
    const { got, path } = seen({ depth: 2, pitch: 12, lean, at: [0.5, 0.35] })
    for (const c of [...got, path]) assert.ok(Number.isFinite(c), `${c} for a lean of ${lean}`)
    assert.ok(path < 200 / 0.05, `${path} cm for a lean of ${lean}`)
  }
  // The moved read finds the object alone: the water's path is the pixel's own, along the eye's ray.
  const { path } = seen({ depth: 0.5, pitch: 45, hidden: true })
  assert.ok(Math.abs(path - 50 * Math.SQRT2) < 0.5, `${path} cm`)
})
