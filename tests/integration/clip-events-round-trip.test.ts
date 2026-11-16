// A clip's events round trip: written by the engine's glTF export into the animation's
// `extras.events` (`scene.exportGltf`), compiled by this checkout's native compiler into the scene
// tables (`compiler/tables/motion/events.rs`), read back by the loader into the clip the model
// plays (`Clip.events`), and told by an action playing it — the clip's length kept past its last
// key, so the events after it are told too; one past the clip's end moved onto it by the compiler
// and told there as the page's own clip tells it, the two clamps on one value; a clip of events
// alone kept as long, its length held by no track, so a walk played beside it keeps its whole
// travel. Skips where the native compiler is not built (`world-partition.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compiled, compiler } from './world-partition.fixture.ts'
import { Scene } from '../../packages/sdk-browser/src/session/world/scene.ts'
import { preparedGraph } from '../../packages/sdk-browser/src/scene/host/prepared/graph.ts'
import { standardSurface } from '../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { assertSceneTables } from '../../packages/sdk-core/src/scene/core/tableContracts.ts'
import type { PreparedSceneTables } from '../../packages/sdk-core/src/scene/core/tableContracts.ts'
import { object } from '../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../packages/sdk-core/src/world/geometry/index.ts'
import { Geometry } from '../../packages/sdk-core/src/world/geometry/geometry.ts'
import { material } from '../../packages/sdk-core/src/world/material/index.ts'
import { animation } from '../../packages/sdk-core/src/world/animation/engine.ts'
import { installRich } from '../../packages/sdk-core/src/world/animation/kit.fixture.ts'

test(
  'the events the export writes are those of the clip the compiled model plays, told as it plays',
  { skip: !existsSync(compiler), timeout: 300_000 },
  async () => {
    const scene = new Scene()
    const hip = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
    hip.name = 'hip'
    scene.add(hip)
    const events = [
      { name: 'foot_left', time: 0.25 },
      { name: 'swing', time: 0.5, duration: 0.25 },
      { name: 'foot_right', time: 0.75 },
      { name: 'land', time: 1.1 },
      { name: 'end', time: 1.2 },
      { name: 'late', time: 1.5 },
    ]
    const moves = [animation.vectorTrack('hip.position', [0, 1], [0, 0, 0, 0, 1, 0])]
    const walk = animation.clip('walk', 1.2, moves, { events })
    const beat = animation.clip('beat', 1.2, [], { events: [{ name: 'tick', time: 1.1 }] })
    const { json, buffers } = await scene.exportGltf(undefined, {
      animations: [walk, beat],
      bufferUri: 'world.bin',
    })
    const root = await mkdtemp(join(tmpdir(), 'trillion3d-clip-events-'))
    try {
      const pointer = fileURLToPath(
        await compiled(root, { gltf: json, bin: Buffer.from(buffers[0]) }),
      )
      const { url } = JSON.parse(await readFile(pointer, 'utf8')) as { url: string }
      const folder = join(dirname(pointer), dirname(url))
      const read = JSON.parse(await readFile(join(folder, 'scene-tables.json'), 'utf8'))
      const tables = assertSceneTables(read) as unknown as PreparedSceneTables
      // The core's nodes alone: what the clips move, no cell opened.
      const { scene: loaded, clips } = await preparedGraph({
        tables: { ...tables, partition: null },
        meshes: tables.document.meshes,
        geometryOf: () => new Geometry(),
        materialOf: () => Promise.resolve(standardSurface()),
      })
      const atEnd = { name: 'late', time: 1.2 }
      assert.deepEqual(
        clips[0].events,
        [...events.slice(0, -1), atEnd],
        'read back as written, the one past the end at it',
      )
      assert.equal(clips[0].duration, 1.2, 'its length, past its last key')
      installRich() // A listener asks the rich update, its family come.
      const heardOf = (clip: typeof walk) => {
        const heard: string[] = []
        const action = animation.createMixer(loaded).clipAction(clip)
        action.onEvent = (name) => void heard.push(name)
        action.onEventEnd = (name) => void heard.push(`/${name}`)
        action.play()
        for (let i = 0; i < 6; i++) action.mixer.update(0.25)
        return heard
      }
      const lap = ['foot_left', 'swing', '/swing', 'foot_right', 'land', 'end', 'late']
      assert.deepEqual(heardOf(clips[0]), [...lap, 'foot_left'], 'a lap told whole, then the next')
      assert.deepEqual(heardOf(walk), [...lap, 'foot_left'], 'the page’s clip told alike')
      assert.deepEqual(
        [clips[1].duration, clips[1].tracks.length],
        [1.2, 0],
        'its length, no track',
      )
      const both = animation.createMixer(loaded)
      both.clipAction(clips[0]).play()
      both.clipAction(clips[1]).play()
      both.update(0.5)
      assert.equal(loaded.getObjectByName('hip')!.position.y, 0.5, 'the walk’s whole travel')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)
