// The read of a model's surface (`model.surface()`): a tile that names its surface with no address
// is refused by name and nothing is fetched for it; a read whose record's last placement is
// destroyed meanwhile stops — no tree more built — and rejects by name, holding nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Model } from '../../physics/tiles/engine.ts'
import { loadedModel, meshLinks } from '../../session/world/models/models.fixture.ts'
import { families } from '../../session/host/families.ts'
import { heldSurface, modelSurface } from './modelSurface.ts'
import { floorAt, served } from './surface.fixture.ts'
import { JOLT_COMMIT } from '../../../../sdk-core/src/contracts/writtenFormats.ts'

test('a tile that names its surface with no address is refused by name, nothing fetched for it', async (t) => {
  const fetched = served(t, { surface: { sha256: 'b'.repeat(64), bytes: 88 } })
  const record = { base: 'https://models.test/odd/' }
  const rock = Object.assign(new Object3D(), { isLoadedModel: true as const, record }) as Model
  await assert.rejects(modelSurface(rock), { code: 'MODEL_SURFACE' })
  assert.deepEqual(fetched, ['physics.json'])
})

test('a read whose record’s last placement is destroyed stops, rejected by name, holding nothing', async (t) => {
  // Each tile's file comes a few turns after it is asked: the model is destroyed meanwhile.
  served(t, { delay: 5 })
  await families.modelSurface.load()
  const { loaded } = loadedModel(meshLinks(1))
  const reading = loaded.surface()
  await new Promise((done) => setTimeout(done, 1))
  loaded.destroy()
  await assert.rejects(reading, (error: { code: string; details: { lasting?: unknown } }) => {
    assert.equal(error.code, 'MODEL_SURFACE')
    assert.equal(error.details.lasting, undefined, 'a new placement may read it')
    return true
  })
  assert.equal(heldSurface(loaded), undefined)
})

/** A rock of its own record, its files at `name/`. */
const rockAt = (name: string) =>
  Object.assign(new Object3D(), {
    isLoadedModel: true as const,
    record: { base: `https://models.test/${name}/` },
  }) as Model

test('a refusal that asking again would meet again says so (`details.lasting`), one that may pass does not', async (t) => {
  const tile = { url: 'objects/floor.bin', sha256: 'a'.repeat(64), bytes: 64, triangles: 2 }
  const cook = (tiles: object[]) => ({
    ...{ formatVersion: 2, jolt: JOLT_COMMIT },
    colliders: [{ kind: 'mesh', primitive: 0, material: 7, tiles }],
    instances: [floorAt(3, 0, 1)],
  })
  const bodies: Record<string, string | null> = {
    none: null,
    unnamed: JSON.stringify(cook([{ ...tile, bounds: [-1, 0, -1, 1, 0, 1] }])),
    format: JSON.stringify({ ...cook([]), formatVersion: 99 }),
    illegible: '{"formatVersion": 2, "col',
    bytes: JSON.stringify(
      cook([
        { ...tile, bounds: [-1, 0, -1, 1, 0, 1], surface: { url: 'objects/s.bin', bytes: 8 } },
      ]),
    ),
  }
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const name = url.split('/')[3]
    if (!url.endsWith('physics.json')) return new Response(new Uint8Array(8))
    const body = bodies[name]
    const headers = { 'content-type': 'application/json' }
    return body === null ? new Response('', { status: 404 }) : new Response(body, { headers })
  })
  for (const name of Object.keys(bodies)) {
    const error = await modelSurface(rockAt(name)).then(
      () => null,
      (refusal: unknown) => refusal as { code?: string; details?: { lasting?: unknown } },
    )
    assert.equal(error?.details?.lasting, true, `${name}: ${error?.code}`)
  }
})

test('a page served in the place of physics.json is refused as one that may pass, naming what came', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response('<!doctype html><title>Sign in</title>', {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
  )
  const error = (await modelSurface(rockAt('portal')).then(
    () => null,
    (refusal: unknown) => refusal,
  )) as { code: string; message: string; details: { lasting?: unknown } }
  assert.equal(error.code, 'PHYSICS_FORMAT')
  assert.equal(error.details.lasting, undefined, 'a portal, a page rewritten: it may pass')
  assert.match(error.message, /200/)
  assert.match(error.message, /text\/html/)
})

test('a surface’s bytes that do not read are refused for good only as the size its cook names', async (t) => {
  const tile = { url: 'objects/floor.bin', sha256: 'a'.repeat(64), bytes: 64, triangles: 2 }
  const surface = { url: 'objects/s.bin', sha256: 'b'.repeat(64), bytes: 88 }
  const cook = JSON.stringify({
    ...{ formatVersion: 2, jolt: JOLT_COMMIT },
    colliders: [
      {
        kind: 'mesh',
        primitive: 0,
        material: 7,
        tiles: [{ ...tile, bounds: [-1, 0, -1, 1, 0, 1], surface }],
      },
    ],
    instances: [floorAt(3, 0, 1)],
  })
  // A portal's page in the file's place, a body cut short: neither is the cook's file.
  const bodies: Record<string, BodyInit> = {
    portal: '<!doctype html><title>Sign in</title>',
    cut: new Uint8Array(40),
  }
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('physics.json'))
      return new Response(cook, { headers: { 'content-type': 'application/json' } })
    return new Response(bodies[url.split('/')[3]])
  })
  for (const name of Object.keys(bodies)) {
    const error = (await modelSurface(rockAt(name)).then(
      () => null,
      (refusal: unknown) => refusal,
    )) as { code: string; details: { lasting?: unknown } } | null
    assert.equal(error?.code, 'SURFACE_FORMAT', name)
    assert.equal(error?.details.lasting, undefined, `${name}: it may pass`)
  }
})

test('a physics.json a store refuses (403), an expired signature among them, is no lasting absence; a 404 is', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const status = url.includes('/hidden/') ? 403 : 404
    return new Response('', { status })
  })
  const lasting = async (name: string) => {
    const error = (await modelSurface(rockAt(name)).then(
      () => null,
      (refusal: unknown) => refusal,
    )) as { code: string; details: { lasting?: unknown } } | null
    assert.equal(error?.code, 'MODEL_SURFACE', name)
    return error?.details.lasting
  }
  assert.equal(await lasting('hidden'), undefined, 'a new signature may read it')
  assert.equal(await lasting('uncooked'), true, 'compiled with no cook')
})
