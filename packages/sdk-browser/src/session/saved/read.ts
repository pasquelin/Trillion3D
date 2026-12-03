import { wearOffsets } from './offsets.ts'
import { withModuleData, type ModuleOption } from '../../../../sdk-core/src/modules/descriptor.ts'
import { SKY_MODULE } from '../../../../sdk-core/src/modules/sky/engine.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/body/engine.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { RECIPES } from '../../../../sdk-core/src/world/geometry/recipes.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { currentKeys } from '../../../../sdk-core/src/contracts/renamedNames.ts'
import { WaterExclusionVolume } from '../../../../sdk-core/src/world/object/waterExclusionVolume.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh, type Primitive } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Sprite } from '../../../../sdk-core/src/world/object/sprite.ts'
import { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Color } from '../../../../sdk-core/src/world/math/color.ts'
import { log } from '../../diagnostic/events/log.ts'
import { isHelper } from '../world/helperMark.ts'
import type { LoadedModel } from '../world/models/loadedModel.ts'
import { worldOfScene, worldPartsOf } from '../world/session.ts'
import type { World } from '../world/world.ts'
import { families } from '../host/families.ts'
import {
  assertSavedScene,
  notSavable,
  type SavedCamera,
  type SavedGeometry,
  type SavedNode,
  type SavedPose,
  type SavedScene,
  type SavedTerrain,
  isSavedTerrain,
} from './format.ts'
import { legacySky, type LegacySkyLight } from './legacySky.ts'
import { readAside } from './modelAside.ts'
import { declareTerrain } from '../../modules/terrain/saved/engine.ts'

/** What reading a scene needs of the scene it fills: its root, its load door, its surroundings. */
type Target = Object3D & {
  background: unknown
  sky: ModuleOption
  load(url: string, options?: { collision?: boolean }): Promise<LoadedModel>
}

/** The typed arrays a saved attribute may name: its values come back in the type they had. */
const TYPED: Record<string, new (values: number[]) => ArrayLike<number>> = {
  Float32Array,
  Float64Array,
  Int8Array,
  Uint8Array,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
}

/** A cube's numbers the sky word saved as an array (`plainSky`), made a typed array once, at the
 *  read: the module reads a cube by its array (`SKY_MODULE.data`), and each write of the sky after
 *  holds this one. */
const cubeNumbers = (value: unknown) =>
  Array.isArray(value) ? Float32Array.from(value as number[]) : value

/** A shape again: its family call, or its vertices. */
function readGeometry(saved: SavedGeometry): Geometry {
  if (saved.recipe) {
    const build = (RECIPES as Record<string, (...args: unknown[]) => Geometry>)[saved.recipe.type]
    if (!build) notSavable(`a shape built by ${saved.recipe.type}`)
    return build(...saved.recipe.args)
  }
  const g = new Geometry()
  if (saved.owner === 'host') g._owner = 'host'
  for (const [name, a] of Object.entries(saved.attributes ?? {})) {
    const Typed = TYPED[a.type] ?? Float32Array
    g.setAttribute(name, new BufferAttribute(new Typed(a.array) as never, a.itemSize, a.normalized))
  }
  if (saved.index) g.setIndex(saved.index)
  for (const group of saved.groups ?? []) g.addGroup(group.start, group.count, group.materialIndex)
  return g
}

/** The kinds of a light that write their intensity in a unit. */
const LAMP_KINDS = ['point', 'spot', 'rectArea']

/** The numbers of a light saved at `version`: before 5, a spot's cone was an `angle` and a
 *  `penumbra` share, the inner cone the angle less that share. */
function savedValues({ values }: NonNullable<SavedNode['light']>, version: number) {
  if (version >= 5) return values
  const { angle, penumbra, ...rest } = values
  if (!Number.isFinite(angle) || !Number.isFinite(penumbra)) return rest
  return { ...rest, outerConeAngle: angle, innerConeAngle: angle * (1 - penumbra) }
}

/** The intensity and unit of a light saved at `version`: before 4, a rectangle's intensity was its
 *  radiance `L`, which is `L / 2` nits (`SceneLight`, version 3); one with no such number is not a
 *  scene of that version, and is refused by name. Before 5, a lamp that named no unit was in
 *  candelas. */
function savedIntensity(saved: NonNullable<SavedNode['light']>, version: number) {
  if (version >= 5 || !LAMP_KINDS.includes(saved.kind))
    return { intensityUnits: saved.intensityUnits }
  if (version >= 4 || saved.kind !== 'rectArea')
    return { intensityUnits: saved.intensityUnits ?? ('candelas' as const) }
  const radiance = saved.values.intensity
  if (!Number.isFinite(radiance))
    throw new EngineError(
      'UNSUPPORTED_SCENE_FORMAT',
      `A version-${version} rectangle light without its radiance`,
      { intensity: radiance },
    )
  return { intensity: radiance / 2, intensityUnits: 'nits' as const }
}

/** A light built again from what was saved of it, in a scene of `version`; what it saved under a
 *  name it had before it was renamed read under its new one (`currentKeys`, its numbers by the
 *  light's maker, `checkOptions`). */
function readLight(
  given: NonNullable<SavedNode['light']>,
  version: number,
  materials: readonly Material[],
) {
  const saved = currentKeys(given)
  const { kind, color, groundColor, target, sh } = saved
  const { atmosphereSun, atmosphereSunIndex, shadowsFog, mobility } = saved
  const { useTemperature, shadowsAir, transmittancePerPixel, sunDiskTint, inverseSquared } = saved
  const { transmission, castHairDeepShadow } = saved
  return new Light(kind, {
    ...savedValues(saved, version),
    ...savedIntensity(saved, version),
    color,
    groundColor,
    target,
    sh: sh ?? undefined,
    atmosphereSun,
    atmosphereSunIndex,
    shadowsFog,
    mobility,
    inverseSquared,
    useTemperature,
    transmission,
    castHairDeepShadow,
    shadowsAir,
    transmittancePerPixel,
    sunDiskTint,
    ...saved.shafts,
    ...saved.cloudShadows,
    ...saved.contactShadows,
    ...saved.shadows,
    ...readLightPattern(saved.lightPattern, materials),
  })
}

/** Gives `o` what every saved node holds: its name, pose, visibility, shadows, render order and
 *  user data. */
function wear(o: Object3D, saved: SavedNode) {
  o.name = saved.name
  readPose(o, saved)
  o.scale.fromArray(saved.scale)
  o.visible = saved.visible
  o.castShadow = saved.castShadow
  o.castsShadowMaps = saved.castsShadowMaps ?? true
  o.farField = saved.farField ?? false
  wearOffsets(o, saved)
  o.renderOrder = saved.renderOrder
  o.userData = saved.userData
}

/** The light pattern a saved light wears: its material out of `materials`, and its settings. */
function readLightPattern(
  saved: NonNullable<SavedNode['light']>['lightPattern'],
  materials: readonly Material[],
) {
  if (!saved) return {}
  const { material, ...settings } = saved
  return { ...settings, lightPattern: materials[material] }
}

/** The up of a node that saved none (`Object3D.up`'s default). */
const DEFAULT_UP = [0, 1, 0]

/** Puts `o` where it was saved, turned as it was: the Euler order first, so the angles follow the
 *  quaternion read after it, never the other way round. */
function readPose(o: Object3D, saved: SavedPose) {
  o.position.fromArray(saved.position)
  const order = saved.rotationOrder ?? 'XYZ'
  if (o.rotation.order !== order) o.rotation.order = order
  o.quaternion.fromArray(saved.quaternion)
  o.up.fromArray(saved.up ?? DEFAULT_UP)
}

/** Puts a camera back where and as it was saved: its pose, its projection and its optics. */
function readCamera(saved: SavedCamera, camera: Camera) {
  readPose(camera, saved)
  camera.projection = saved.projection
  Object.assign(camera, saved.optics)
  camera.fitAspect = saved.fitAspect === true
}

/** The mesh or sprite a saved node held, over the geometries and materials read. */
function readMesh(
  saved: NonNullable<SavedNode['mesh']>,
  geometries: Geometry[],
  materials: Material[],
) {
  const worn = saved.material
  const matter = Array.isArray(worn) ? worn.map((i) => materials[i]) : materials[worn]
  const { geometry, primitive, center } = saved
  let o: Object3D
  if (primitive === 'sprite') {
    const sprite = new Sprite(matter as Material)
    sprite.geometry = geometries[geometry]
    if (center) sprite.center.set(center[0], center[1])
    o = sprite
  } else o = new Mesh(geometries[geometry], matter, primitive as Primitive)
  if (saved.waterBody) (o as Mesh).waterBody = { ...saved.waterBody }
  return o
}

/** Gives `o` the body its saved node declares, through its own `physics` — a mesh's, a group's,
 *  whichever node holds one —, once it wears its name. One its setter refuses — a shape of a type
 *  the engine makes none of, a group's body of no shape — is reported naming the node, what it
 *  declared and why, and left out: the node is kept bodiless and the scene read on, as a model's
 *  node set aside that does not read (`readAside`). A node that holds none (a light, a bare node)
 *  is given none. */
function readBody(o: Object3D, physics: SavedNode['physics']) {
  const holder = o as { physics?: PhysicsOption | null }
  if (!physics || !('physics' in holder)) return
  try {
    holder.physics = physics
  } catch (error) {
    log.warn('scene: a node’s body does not read, left out', { node: o.name, physics, error })
  }
}

/** `o` taken out of the scene by a read: each terrain in it, built or declared, leaves its world as
 *  its `dispose` makes it — one taken out still bound would build for ever, one declared held for
 *  ever —, then `o` leaves its parent. A terrain declared and built since the read began — its
 *  module started meanwhile — is the terrain built in its place (`_builtAs`): that one leaves. */
function leave(o: Object3D) {
  // `as`: a declared terrain alone holds a `_builtAs`; any other node reads none.
  const node = (o as Object3D & { _builtAs?: Object3D | null })._builtAs ?? o
  const lands: { dispose(): void }[] = []
  node.traverse((at) => void (isSavedTerrain(at) && lands.push(at)))
  for (const land of lands) land.dispose()
  node.removeFromParent()
}

/** A model or a terrain that could not be read leaves the scene as it was: every load still running
 *  is waited for — one may start another under it — and every model that arrived goes again, every
 *  terrain made leaves its world (`leave`). */
async function dropLoads(loads: Promise<Object3D>[]) {
  for (let settled = -1; settled !== loads.length;) {
    settled = loads.length
    await Promise.allSettled(loads)
  }
  for (const load of await Promise.allSettled(loads))
    if (load.status === 'fulfilled') leave(load.value)
}

/** A terrain a read declared while its world's terrain module was off (`declareTerrain`). */
type Declared = ReturnType<typeof declareTerrain>

/** The terrain `saved` describes, made again in the world `scene` is the scene of, wearing
 *  `material`: its family fetched by the first (`../../modules/terrain/terrainCode.ts`,
 *  `readTerrain`). The world's terrain module off, it is declared, its family not fetched
 *  (`declareTerrain`), and filed in `declared`: built at the module's start, or once the read added
 *  it if the module started meanwhile. A scene of no world holds none: refused by name. */
async function readTerrainOf(
  scene: Target,
  saved: SavedTerrain,
  material: Material,
  declared: Declared[],
) {
  const world = worldOfScene(scene)
  if (!world)
    throw new EngineError(
      'UNSUPPORTED_SCENE_UPDATE',
      'This scene holds no terrain: it has no world',
    )
  const terrains = worldPartsOf(world)?.modules?.terrains
  if (terrains && !terrains.on) {
    const land = declareTerrain(world as World, terrains, saved, material)
    declared.push(land)
    return land
  }
  return (await families.terrain.load()).readTerrain(world as World, saved, material)
}

/** The bodies each water exclusion volume of `built` names, found again: ranks in the saved tree
 *  of `tops` read depth first, or a loaded model's node by its name. Returns those volumes. */
function nameBodies(tops: readonly SavedNode[], built: ReadonlyMap<SavedNode, Object3D>) {
  const ranked: Object3D[] = [],
    volumes: WaterExclusionVolume[] = []
  const rankAll = (saved: SavedNode) => {
    ranked.push(built.get(saved)!)
    saved.children.forEach(rankAll)
  }
  tops.forEach(rankAll)
  for (const [saved, o] of built) {
    if (!saved.waterExclusion) continue
    const volume = o as WaterExclusionVolume
    volume.bodies = saved.waterExclusion.bodies.map((ref) => {
      const body =
        typeof ref === 'number'
          ? ranked[ref]
          : ref && (ranked[ref.model] as LoadedModel | undefined)?.getObjectByName(ref.name)
      // A body the save could not name keeps its place in the list, as a node that is in no scene.
      return body ?? new Object3D()
    })
    volumes.push(volume)
  }
  return volumes
}

/** Each terrain of `declared` a volume of `volumes` names made to follow the terrain built in its
 *  place (`_stood`): those volumes name the terrain once it stands in. What the read resolved, the
 *  read follows; a page's own references to the declared node do not. Made of the volumes alone,
 *  never of the read's state: a terrain declared for a project's whole life keeps no saved scene
 *  alive. */
export function followVolumes(
  declared: readonly Declared[],
  volumes: readonly WaterExclusionVolume[],
) {
  for (const land of declared) {
    const naming = volumes.filter((volume) => volume.bodies.includes(land))
    if (naming.length)
      land._stood = (built) => {
        for (const volume of naming)
          volume.bodies = volume.bodies.map((body) => (body === land ? built : body))
      }
  }
}

/**
 * Fills `scene` with a saved scene (`format.ts`) in place of what it held, its `helper` marks
 * excepted: every node, shape, material and light built again through the families, each loaded
 * model loaded again from its address, siblings in their order; each terrain of what it held
 * leaves its world (`leave`). `camera`, when given, is put where the scene was saved from
 * (`wearScene`). Another format or version, or a model that cannot be loaded, is refused by name
 * and the scene is left as it was; a node's body that does not read is reported and left out, the
 * node and the rest read (`readBody`).
 */
export async function readScene(scene: Target, json: unknown, camera?: Camera) {
  assertSavedScene(json)
  const geometries = json.geometries.map(readGeometry)
  const materials = json.materials.map((m) => new Material(m.kind, m.parameters))
  /** Every model load started: `load` adds each model to the scene as it arrives. */
  const loads: Promise<Object3D>[] = []
  /** The last visible sky light node of a version-2 scene: the sky module's sky light now. */
  let skyLight: LegacySkyLight | undefined
  /** Every node built, by the saved node it was read from. */
  const built = new Map<SavedNode, Object3D>()
  /** Every terrain declared, its world's terrain module off (`readTerrainOf`). */
  const declared: Declared[] = []
  const node = async (saved: SavedNode): Promise<Object3D> => {
    let o: Object3D
    if (saved.mesh) {
      o = readMesh(saved.mesh, geometries, materials)
    } else if (saved.light?.kind === 'sky') {
      if (saved.visible) skyLight = saved.light
      o = new Object3D() // its place and children stay; its light is the sky module's part
    } else if (saved.light) {
      o = readLight(saved.light, json.formatVersion, materials)
    } else if (saved.model) {
      const load = scene.load(saved.model.url, { collision: saved.model.collision })
      loads.push(load)
      const model = await load
      readAside(model, saved.model.noCollision)
      o = model
    } else if (saved.waterExclusion) {
      o = new WaterExclusionVolume()
      ;(o as WaterExclusionVolume).mode = saved.waterExclusion.mode
    } else if (saved.terrain) {
      const material = materials[saved.terrain.material]
      const load = readTerrainOf(scene, saved.terrain, material, declared)
      loads.push(load)
      o = await load
    } else o = saved.kind === 'group' ? new Group() : new Object3D()
    built.set(saved, o)
    wear(o, saved)
    readBody(o, saved.physics)
    const children = await Promise.all(saved.children.map(node))
    for (const child of children) o.add(child)
    return o
  }
  // The `helper` marks are how the scene is worked on: they stay, as `toJSON` left them out.
  const before = scene.children.filter((child) => !isHelper(child))
  let children: Object3D[]
  try {
    children = await Promise.all(json.children.map(node))
  } catch (error) {
    await dropLoads(loads)
    throw error
  }
  followVolumes(declared, nameBodies(json.children, built))
  for (const child of before) leave(child)
  for (const child of children) scene.add(child)
  // Its terrain module started while the read was under way: a terrain declared is built now that
  // it stands in the scene, as the module's start builds one (`_build`).
  for (const land of declared) land._build()
  wearScene(scene, json, skyLight, camera)
}

/** What `json` says of `scene` beyond its nodes worn: its background, its sky — a version-2 scene's
 *  last visible sky light node (`skyLight`) is the sky module's sky light now —, and `camera`, when
 *  given, put where the scene was saved from. */
function wearScene(
  scene: Target,
  json: SavedScene,
  skyLight: LegacySkyLight | undefined,
  camera: Camera | undefined,
) {
  scene.background = json.background && new Color().setRGB(...json.background)
  scene.sky =
    (json.sky && withModuleData(SKY_MODULE, json.sky, cubeNumbers)) ??
    legacySky(json, skyLight) ??
    null
  if (camera && json.camera) readCamera(json.camera, camera)
}
