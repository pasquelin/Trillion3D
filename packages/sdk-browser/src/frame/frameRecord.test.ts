import test from 'node:test'
import assert from 'node:assert/strict'
import { frameRecord, restFrameRecords } from './frameRecord.ts'

/** What a frame leaves in a record: an object of the session, which outlives it there. */
const sessionObject = () => ({ session: true })

test('a record at rest names nothing a frame wrote since its module made it', () => {
  const record = frameRecord({} as { view?: object; count?: number })
  record.view = sessionObject()
  record.count = 3
  restFrameRecords()
  assert.equal(record.view, undefined)
  assert.equal(record.count, 3, 'a number names nothing: left, never an undefined that would box')
  assert.ok('view' in record, 'the field stays, its value let go: the shape a frame reads is kept')
})

test("a record's first values come back, a part its module made the same object", () => {
  const eye = [0, 0, 0]
  const record = frameRecord({
    size: [0, 0],
    camera: { eye, world: undefined as object | undefined },
    time: 0,
  })
  const { camera, size } = record
  record.time = 2
  record.size = [640, 480]
  camera.eye = [1, 2, 3]
  camera.world = sessionObject()
  eye[1] = 9
  restFrameRecords()
  assert.equal(record.time, 0)
  assert.equal(record.size, size, 'the first list, not the one a frame set')
  assert.equal(record.camera, camera)
  assert.equal(camera.eye, eye)
  assert.equal(camera.world, undefined)
  assert.deepEqual(eye, [0, 0, 0], 'a part held by a part is put back too')
})

test('a list goes back to its first length and slots, a map and a set empty', () => {
  const kept = { kept: true }
  const list = frameRecord([kept] as object[])
  list[0] = sessionObject()
  list.push(sessionObject(), sessionObject())
  const map = frameRecord(new Map<string, object>([['first', kept]]))
  map.set('drawn', sessionObject())
  const set = frameRecord(new Set<object>())
  set.add(sessionObject())
  restFrameRecords()
  assert.deepEqual(list, [kept])
  assert.equal(list[0], kept)
  assert.equal(map.size, 0)
  assert.equal(set.size, 0)
})

test('a frozen part is no record: left as it is', () => {
  const NONE = Object.freeze([0, 0, 0])
  const record = frameRecord({ eye: NONE as readonly number[] })
  record.eye = [4, 5, 6]
  assert.doesNotThrow(() => restFrameRecords())
  assert.equal(record.eye, NONE)
})
