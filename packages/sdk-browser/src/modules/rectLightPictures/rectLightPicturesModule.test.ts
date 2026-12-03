// The rect light pictures are a module, on by default: a world that says nothing draws its pictured
// rectangles as it always did. Off, every rectangle shines as one that names no picture — the image
// a scene whose rectangles name none draws —: no atlas made nor drawn, none of its programs asked,
// the lit programs asked as for such a scene; the stop gives back every rectangle's lanes and the
// atlas (retired, destroyed at once outside a frame), and the start makes them again from the
// pictures the host registered, which stay registered. The pictures draw no pass of their own, so
// the module's life has the session follow its word (`Engine.followModule('rectLightPictures')`); a session
// opened while it is off is told so and makes nothing.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { RECT_LIGHT_PICTURES_MODULE } from '../../../../sdk-core/src/modules/rectLightPictures/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { RECT } from '../../../../sdk-core/src/scene/light/store.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { litSession, settleImages, sunAnd } from '../../frame/slots/passSlot.fixture.ts'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import { pickKeyOf } from '../../frame/prepare/contractLight.ts'
import { createRectLightImages } from '../../lighting/rectLightAtlas/images.ts'
import { refreshLightPictures } from '../../frame/io/hostApi.ts'
import { followRectLightPictures, picturedRectLights, rectAtlasResources } from './frame.ts'
import { createRectLightPicturesGate } from './world/engine.ts'

/** A rectangle that maps the picture `window` on its face. */
const PICTURED: SceneLight = { ...RECT, id: 'panel', sourceTexture: 'window' }

type Session = ReturnType<typeof litSession>

/** The textures labelled `label` `session`'s device made and has not destroyed. */
const alive = ({ gpu }: Session, label: string) =>
  gpu.textures.filter((made) => made.label === label && !gpu.destroyed.includes(made)).length

/** The atlases and the pictures' mip chains `session` holds. */
const held = (session: Session) => [
  alive(session, 'Trillion3D rect light atlas'),
  alive(session, 'Trillion3D rect light picture'),
]

/** The width of the place the pictured rectangle of `session` holds in the atlas, 0 for none. */
const placeOf = ({ rt }: Session) => {
  const { store } = rt.lights
  return store.rectAtlasSlotOf(store.ids.indexOf(PICTURED.id)).width
}

/** The lit quad under the sun with the pictured rectangle, its picture registered as the page's
 *  `world.setRectLightTexture` does, its world's modules over the pictures' life
 *  (`createSlotLife`), told as a world tells its open session — `session`, once opened — to follow
 *  the word. */
function picturedWorld(t: TestContext) {
  const gate = createRectLightPicturesGate()
  const followed: boolean[] = []
  let session: Session | undefined
  const life = createSlotLife(gate, () => {
    if (session) followed.push(session.backend.followModule('rectLightPictures'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { rectLightPictures: life },
  })
  t.after(async () => {
    modules.dispose()
    await session?.close()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const sceneLights = sunAnd(PICTURED)
    const rectLightImages = createRectLightImages()
    rectLightImages.set('window', { width: 8, height: 8 })
    session = litSession({ sceneLights, rectLightImages, rectLightPicturesGate: gate })
    modules.opened()
    return session
  }
  return { gate, followed, modules, open }
}

test('the rect light pictures module is on by default, with no part; their settings are no module’s', () => {
  const { name, enabledByDefault, requires, parts } = RECT_LIGHT_PICTURES_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['rectLightPictures', true, [], []])
  assert.equal(
    MODULE_SETTING_FAMILIES.rectLightAtlas,
    undefined,
    'the sampled lighting picks its program by sampledLightsTexturedRectLights',
  )
})

test("the pictures' word turns their world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createRectLightPicturesGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { rectLightPictures: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('rectLightPictures')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('rectLightPictures', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('rectLightPictures', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('off, the lit programs count no pictured rectangle and bind no atlas', () => {
  const gate = createRectLightPicturesGate()
  const rt = {
    context: { rectLightPicturesGate: gate },
    lights: { store: { sourceTextured: 2 }, rectAtlas: { view: {} } },
  } as unknown as WebgpuPagesRuntime
  assert.equal(picturedRectLights(rt), 2)
  gate.drawn = false
  assert.equal(picturedRectLights(rt), 0, 'asked as a scene whose rectangles name none')
  assert.equal(rectAtlasResources(rt), undefined, 'the stand-in bound in its place')
})

test('a picture written while no rectangle wears one draws nothing again: off, or none named', () => {
  const gate = createRectLightPicturesGate()
  let moved = 0
  const rt = {
    context: { rectLightPicturesGate: gate },
    lights: { store: { sourceTextured: 1 } },
    capture: { capturedRevision: 5 },
    run: { gate: { movedInPlace: () => void moved++ } },
  } as unknown as WebgpuPagesRuntime
  gate.drawn = false
  refreshLightPictures(rt)
  assert.deepEqual([moved, rt.capture.capturedRevision], [0, 5], 'off: the image cannot change')
  gate.drawn = true
  refreshLightPictures(rt)
  assert.deepEqual([moved, rt.capture.capturedRevision], [1, -1], 'worn: drawn again')
  Object.assign(rt.lights.store, { sourceTextured: 0 })
  refreshLightPictures(rt)
  assert.equal(moved, 1, 'none named: nothing drawn again')
})

test('on: the picture drawn and worn; off: the lanes and the atlas given back, none made; on again: worn', async (t) => {
  const world = picturedWorld(t)
  const session = world.open()
  await session.backend.prepare()
  await settleImages(session)
  assert.equal(held(session)[0], 1, 'its atlas made')
  assert.ok(placeOf(session) > 0, 'the rectangle wears its picture')
  assert.equal(pickKeyOf(session.rt).profileless, false, 'its lit program reads the pictures')
  world.modules.page.set('rectLightPictures', false)
  assert.deepEqual(world.followed, [true], 'followed once, holding them')
  assert.deepEqual(held(session), [0, 0], 'the atlas and the pictures given back')
  assert.equal(placeOf(session), 0, 'the rectangle shines as one that names none')
  assert.equal(session.rt.lights.rectAtlas, undefined, 'the slots let go')
  assert.equal(pickKeyOf(session.rt).profileless, true, 'the lit program of a scene with none')
  await settleImages(session)
  assert.deepEqual([...held(session), placeOf(session)], [0, 0, 0], 'off: none made')
  assert.equal(session.rt.lights.rectAtlas, undefined, 'off: no slot followed')
  assert.ok(session.rt.context.rectLightImages?.get('window'), 'the picture stays registered')
  world.modules.page.set('rectLightPictures', true)
  await settleImages(session)
  assert.deepEqual(world.followed, [true, true], 'the start followed, its views drawn again')
  assert.equal(held(session)[0], 1, 'back on: an atlas made again')
  assert.ok(placeOf(session) > 0, 'back on: worn again')
  assert.equal(pickKeyOf(session.rt).profileless, false, 'back on: read by the lit program')
})

test('a session opened after the stop honours it from its first image: nothing asked, nothing made', async (t) => {
  const world = picturedWorld(t)
  world.modules.page.set('rectLightPictures', false)
  const session = world.open()
  assert.deepEqual(world.followed, [false], 'told as it opened, holding nothing')
  await session.backend.prepare()
  await settleImages(session)
  assert.deepEqual([...held(session), placeOf(session)], [0, 0, 0])
  assert.equal(session.rt.lights.rectAtlas, undefined, 'no slot followed')
  assert.equal(picturedRectLights(session.rt), 0, 'its programs asked as for a scene with none')
  assert.equal(pickKeyOf(session.rt).profileless, true)
})

test("a world's word on the rect light pictures has its open session follow it, no other module's release", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  const said = told.said.length
  world.modules.set('rectLightPictures', false)
  assert.deepEqual(told.said.slice(said), ['rectLightPictures'], 'the stop followed, nothing else')
  const frames = told.frames
  world.modules.set('rectLightPictures', true)
  assert.deepEqual(
    told.said.slice(said),
    ['rectLightPictures', 'rectLightPictures'],
    'the start too',
  )
  assert.equal(told.frames, frames + 1, 'an image asked')
})

test('the start asks an image only where a rectangle names a picture', () => {
  const rt = {
    context: { rectLightPicturesGate: createRectLightPicturesGate() },
    lights: { store: { sourceTextured: 0 } },
  } as unknown as WebgpuPagesRuntime
  assert.equal(followRectLightPictures(rt), false, 'nothing to wear: the image cannot change')
  Object.assign(rt.lights.store, { sourceTextured: 1 })
  assert.equal(followRectLightPictures(rt), true, 'a rectangle wears one again')
})

test("a world's turn whose follow says nothing changed asks no image: a stop that held nothing, a start with nothing to wear", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  told.held = false
  const frames = told.frames
  world.modules.set('rectLightPictures', false)
  world.modules.set('rectLightPictures', true)
  assert.equal(told.frames, frames, 'no image asked')
})

test('a session opened while the rect light pictures are off and held nothing is asked no image', (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  told.held = false
  const said = told.said.length
  world.modules.set('rectLightPictures', false)
  opened()
  // The modules off by default (the path tracing, the sampled lighting) are told as it opens too.
  const followed = told.said.slice(said).filter((name) => name === 'rectLightPictures')
  assert.deepEqual([followed.length, told.frames], [1, 0])
})

/** What `session`'s device made of the rectangles' pictures so far: their textures, buffers and
 *  groups, by their labels and their layouts'. */
const madeForPictures = ({ gpu }: Session) => [
  gpu.textures.filter((made) => made.label?.startsWith('Trillion3D rect light')).length,
  gpu.buffers.filter((made) => made.label?.startsWith('rect light')).length,
  gpu.bindGroups.filter((group) =>
    (group.layout as { label?: string }).label?.startsWith('rect light'),
  ).length,
]

test('a live picture refreshed every image is drawn again into its place, making no texture, buffer nor group once warm', async (t) => {
  const world = picturedWorld(t)
  const session = world.open()
  await session.backend.prepare()
  await settleImages(session)
  const images = session.rt.context.rectLightImages!
  /** One image of the picture written in place by the host (a video's frame). */
  const refreshed = async () => {
    images.refresh('window')
    refreshLightPictures(session.rt)
    await settleImages(session, 1)
  }
  await refreshed()
  const made = madeForPictures(session)
  const copies = session.gpu.imageCopies.length
  const place = placeOf(session)
  for (let image = 0; image < 8; image++) await refreshed()
  assert.equal(session.gpu.imageCopies.length - copies, 8, 'the picture copied again each image')
  assert.deepEqual(madeForPictures(session), made, 'into what the first refresh made')
  assert.equal(placeOf(session), place, 'in the place it holds')
})
