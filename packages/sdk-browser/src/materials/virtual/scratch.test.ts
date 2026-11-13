// #362: the working texture of a page texture is uploaded the way a host texture reads it: a
// canvas, a video frame or a turned and tiled picture, `flipY` by default, lands with its last row
// at v = 0; a picture that says `flipY: false` (a decoded glTF image, raw texels) lands as it is.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTileScratch } from './scratch.ts'
import { texture } from '../live/index.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { assertRefused } from '../../../../../tests/kit/gpuErrors.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'

type Copy = {
  source: { source: unknown; flipY?: boolean }
  destination: { premultipliedAlpha?: boolean }
}

/** Uploads a page texture — the engine's record itself — into a working texture; returns the
 *  external copies and the texel rows written. */
function upload(map: Texture, [width, height]: [number, number]) {
  installGpuGlobals()
  const { device } = fakeDevice(BACKEND)
  const copies: Copy[] = [],
    rows: Uint8Array[] = [],
    origins: GPUOrigin3D[] = []
  Object.assign(device.queue, {
    copyExternalImageToTexture: (source: Copy['source'], destination: Copy['destination']) =>
      copies.push({ source, destination }),
    writeTexture: (to: { origin: GPUOrigin3D }, data: Uint8Array) => {
      rows.push(new Uint8Array(data))
      origins.push(to.origin)
    },
  })
  const scratch = createTileScratch(device, {
    map,
    width,
    height,
    format: 'rgba8unorm',
    errorCode: 'NONE',
  })
  return { copies, rows, origins, scratch }
}

test('a canvas is copied with its rows flipped, its last row at v = 0', () => {
  const canvas = { width: 1, height: 1 } as HTMLCanvasElement
  const { copies } = upload(texture.canvas(canvas), [1, 1])
  assert.equal(copies.length, 1)
  assert.equal(copies[0].source.source, canvas)
  assert.equal(copies[0].source.flipY, true)
})

test('a video frame is copied with its rows flipped', () => {
  const video = {
    videoWidth: 1,
    videoHeight: 1,
    paused: true,
    ended: false,
    addEventListener() {},
  } as unknown as HTMLVideoElement
  const { copies } = upload(texture.video(video), [1, 1])
  assert.equal(copies[0].source.flipY, true)
})

// The device throws on a video that holds no frame: a dome worn with a film not loaded yet took the image down.
test('a video with no frame copies nothing, its next picture does', () => {
  const video = {
    videoWidth: 1,
    videoHeight: 1,
    readyState: 1,
    paused: true,
    ended: false,
    addEventListener() {},
  }
  const { copies, scratch } = upload(texture.video(video as unknown as HTMLVideoElement), [1, 1])
  assert.equal(copies.length, 0, 'no frame yet')
  video.readyState = 2
  scratch.fill()
  assert.equal(copies.length, 1, 'its frame')
  video.readyState = 1
  scratch.fill()
  assert.equal(copies.length, 1, 'none while it seeks: what it holds stays')
})

test('a turned, tiled picture is flipped at upload, its placement left to the sampler', () => {
  const canvas = { width: 1, height: 1 } as HTMLCanvasElement
  const tile = texture.canvas(canvas)
  tile.wrap = 'repeat'
  tile.repeat.set(4, 4)
  tile.rotation = Math.PI / 6
  const { copies } = upload(tile, [1, 1])
  assert.equal(copies[0].source.flipY, true)
})

test('a picture that says flipY false is copied as it is', () => {
  const canvas = { width: 1, height: 1 } as HTMLCanvasElement
  const kept = texture.canvas(canvas)
  kept.flipY = false
  assert.equal(upload(kept, [1, 1]).copies[0].source.flipY, false)
})

// #43: texels the RGBA8 working texture cannot be filled from — floats named as bytes, fewer bytes
// than the size holds in their format, floats bound for a data map — are refused in
// `texelsReason`'s words, never written as RGBA8 to draw wrong or fail the device's validation.
test('texels the RGBA8 working texture cannot be filled from are refused by name', () => {
  const refused: [string, ...Parameters<typeof texture.data>][] = [
    ['texel storage is unsupported: RGBA takes bytes (a Uint8Array)', new Float32Array(16), 2, 2],
    ['texel storage holds 8 values, not 2×2 RGBA', new Uint8Array(8), 2, 2],
    ['texel storage holds 8 values, not 2×2 RGB', new Uint8Array(8), 2, 2, 'rgb'],
    ['texel storage holds 3 values, not 2×2 R', new Uint8Array(3), 2, 2, 'r'],
    [
      "texel format RGBA32F is held by a colour map's half-float pool alone",
      new Float32Array(16),
      2,
      2,
      'rgba32f',
    ],
  ]
  for (const [message, ...texels] of refused)
    assert.throws(() => upload(texture.data(...texels), [2, 2]), { message })
})

// Unreal samples a G8 texture grey and an RGB8 one opaque: texels of one or three bytes go up
// widened to the working texture's RGBA8, a grey g as (g, g, g, 255), a colour as (r, g, b, 255).
test('grey and colour texels go up widened to RGBA8: (g, g, g, 255) and (r, g, b, 255)', () => {
  const grey = upload(texture.data(new Uint8Array([10, 20, 30, 40]), 2, 2, 'r'), [2, 2])
  assert.deepEqual(
    [...grey.rows[0]],
    [10, 10, 10, 255, 20, 20, 20, 255, 30, 30, 30, 255, 40, 40, 40, 255],
  )
  const texels = Uint8Array.from({ length: 12 }, (_, i) => i + 1)
  const colour = upload(texture.data(texels, 2, 2, 'rgb'), [2, 2])
  assert.deepEqual([...colour.rows[0]], [1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255, 10, 11, 12, 255])
})

// A live picture of raw texels written a few rows at a time (`Texture.writeRows`, a terrain's
// painted weights) sends those rows alone, as Unreal's `UpdateTextureRegions` does; any other
// write of it, or rows past what the working texture sent, the whole picture.
test('rows written in place go up alone; a whole write, the whole picture', () => {
  for (const flipY of [true, false]) {
    const texels = new Uint8Array(4 * 4 * 8),
      map = new Texture({ data: texels, width: 4, height: 8 })
    map.flipY = flipY
    const { rows, origins, scratch } = upload(map, [4, 8])
    assert.equal(rows.at(-1)!.length, 4 * 4 * 8, 'its first picture whole')
    texels.fill(7, 4 * 4 * 2, 4 * 4 * 4)
    map.writeRows(2, 3)
    scratch.fill()
    assert.deepEqual([...rows.at(-1)!], new Array(2 * 16).fill(7), `rows 2 and 3, flipY ${flipY}`)
    assert.deepEqual(origins.at(-1), [0, 2, 0])
    map.writeRows(6, 6)
    map.writeRows(5, 5)
    scratch.fill()
    assert.equal(rows.at(-1)!.length, 2 * 16, 'the rows written since: 5 and 6')
    map.needsUpdate = true
    scratch.fill()
    assert.equal(rows.at(-1)!.length, 4 * 4 * 8, 'a whole write: the whole picture')
    for (let k = 0; k < 17; k++) map.writeRows(1, 1)
    scratch.fill()
    assert.equal(rows.at(-1)!.length, 4 * 4 * 8, 'more writes since than are kept: whole')
    map.writeRows(7, 30)
    scratch.fill()
    assert.equal(rows.at(-1)!.length, 16, 'rows past the last: the last alone')
    for (const [first, last] of [
      [-1, 2],
      [3, 2],
      [0.5, 2],
    ])
      assert.throws(() => map.writeRows(first, last), RangeError)
  }
})

// A host texture that says `premultiplyAlpha` lands with its colour times its alpha.
test('a premultiplyAlpha canvas is copied premultiplied; one that does not say so is not', () => {
  const canvas = { width: 1, height: 1 } as HTMLCanvasElement
  const host = new Texture(canvas)
  host.premultiplyAlpha = true
  assert.equal(upload(host, [1, 1]).copies[0].destination.premultipliedAlpha, true)
  assert.equal(
    upload(texture.canvas(canvas), [1, 1]).copies[0].destination.premultipliedAlpha,
    false,
  )
})

// A colour working texture's levels are written by a compute pass, and an sRGB format takes no
// storage: it is `rgba8unorm` with storage, read and copied through its sRGB view, whose usage
// names no storage binding (the device lost at prepare in Chrome otherwise).
test('a colour working texture is stored rgba8unorm with storage, viewed in the pool format', () => {
  installGpuGlobals()
  const { device, textures } = fakeDevice(BACKEND)
  const created: GPUTextureDescriptor[] = [],
    create = device.createTexture.bind(device)
  device.createTexture = (descriptor) => (created.push(descriptor), create(descriptor))
  const map = new Texture({ data: new Uint8Array(16), width: 2, height: 2 })
  const scratch = createTileScratch(device, {
    map,
    width: 2,
    height: 2,
    format: 'rgba8unorm-srgb',
    errorCode: 'NONE',
  })
  assert.equal(textures.at(-1)!.format, 'rgba8unorm')
  assert.deepEqual([...created[0].viewFormats!], ['rgba8unorm-srgb'])
  assert.ok(created[0].usage & GPUTextureUsage.STORAGE_BINDING)
  assert.equal(scratch.chain().format, 'rgba8unorm-srgb', 'its levels read decoded')
  // Its sRGB reads name a usage without storage binding: one left to the texture's is refused.
  scratch.reduce()
  assertRefused(() => scratch.texture.createView({ format: 'rgba8unorm-srgb' }), /StorageBinding/)
  scratch.destroy()
})
