import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { createWorldLights } from './lights.ts'
import { isInstancedNode, isLightNode } from '../../scene/host/graph/kinds.ts'
import type { WorldContents } from './contentsAhead.ts'
import type { WorldNotice, WorldSceneLink } from './scene.ts'
import type { Batch } from './batches.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import type { ModuleOption } from '../../../../sdk-core/src/modules/descriptor.ts'
import type { WorldNotices } from '../../diagnostic/world/worldNotices.ts'

type Parts = {
  contents: WorldContents
  lights: ReturnType<typeof createWorldLights>
  /** Asks the session for a new frame. */
  invalidate: () => void
  /** The lights are written again before the next frame, which it asks for. */
  relight: () => void
  /** Only the pictures the lights hold are handed again before the next frame, which it asks
   *  for: the lights as they were. */
  repicture: () => void
  /** Folds a scene change into the next resolution. */
  schedule: () => void
  /** The scene's word on the sky module: applied at once, the lights written again. */
  sky: (option: ModuleOption) => void
  /** The world's channel, which says what it has to say of its scene. */
  notices: Pick<WorldNotices, 'say'>
}

/**
 * What a world's scene tells its runtime: a pose moved (the row is written before the next
 * frame, the lights again when one it holds moved), a frame asked with nothing moved yet (a
 * sequence's play or jump, no row written), a parent's children changed, a mesh's
 * geometry or material was written (both resolved again, off the frame), only the values of
 * its material's graph (written in place, the next frame drawing them), or only the picture a
 * light holds (handed again, the lights as they were), or a model's image shown live or given back
 * (a frame asked, whose follow of the texture records copies its picture in place or seats it
 * anew, a path traced image starting over there). A background change is
 * no change of structure: a frame is asked, which writes it (`background.ts`); a sky word is
 * applied by the world's modules (`worldModules.ts`), which write the lights again.
 */
export function createWorldLink(parts: Parts): WorldSceneLink {
  const { contents, lights, schedule } = parts
  // Rows written by their owner: the bounds and the frame follow.
  const rowsWritten = () => (lights.boundsMoved(), parts.invalidate())
  return {
    pose(node: Object3D) {
      contents.moved(node)
      if (!isLightNode(node) || node.children.length) lights.boundsMoved()
      if (lights.held && lights.holds(node)) parts.relight()
      else parts.invalidate()
    },
    frame: () => parts.invalidate(),
    posed(nodes: readonly Object3D[]) {
      let relight = false
      for (const node of nodes) {
        contents.moved(node)
        relight ||= !!lights.held && lights.holds(node)
      }
      lights.boundsMoved()
      if (relight) parts.relight()
      else parts.invalidate()
    },
    structure(parent: Object3D) {
      contents.changed(parent)
      contents.poses.structure(parent)
      lights.structure()
      schedule()
    },
    left: (node: Object3D) => contents.left(node),
    entered: (node: Object3D) => enteredNode(parts, node),
    // A mesh's row carries the flag, written as a pose is; a light's is written with the lights.
    shadow(node: Object3D) {
      if (isLightNode(node)) return parts.relight()
      contents.moved(node)
      parts.invalidate()
    },
    instances(node: Object3D, from: number, to: number) {
      contents.instances(node, from, to)
      rowsWritten()
    },
    content: (node: Object3D) => writtenContent(parts, node),
    picture: () => parts.repicture(),
    values: (node: Object3D) => writtenValues(parts, node),
    seat: (node) => handSeat(contents, node),
    seatEpoch: () => contents.seatEpoch,
    placed(batch, from, to) {
      contents.poses.touchRange(batch as Batch, from, to)
      rowsWritten()
    },
    // The background is what a sky light gives a scene without an atmosphere: the lights follow it.
    background() {
      parts.relight()
      parts.invalidate()
    },
    sky: parts.sky,
    image: (notice) => shownImage(parts, notice),
  }
}

/** `node` entered: its parent's `structure` follows, which schedules the resolution that reads it. A
 *  light back since the last take is compared with what the session holds of it: written while away,
 *  nobody was told. A new one is said by the take that finds it. */
function enteredNode(parts: Parts, node: Object3D) {
  if (parts.contents.entered(node) && isLightNode(node)) parts.relight()
}

/** A model's image was shown live or given back: `notice` said, a frame asked, whose follow of the
 *  texture records moves the scene in place itself — once, whoever wrote the picture
 *  (`../../frame/io/pictureSizes.ts`). */
function shownImage(parts: Parts, notice?: WorldNotice) {
  if (notice) parts.notices.say(notice.kind, notice.message, notice.context)
  parts.invalidate()
}

/** `node`'s content was written: a light's is written with the lights; a mesh's geometry or
 *  material, or a material a placement of a model wears in its stead, is resolved again. */
function writtenContent(parts: Parts, node: Object3D) {
  const { contents, lights, schedule } = parts
  if (isLightNode(node)) return parts.relight()
  // A placement of a model dressed in another material: its rows are seated again.
  if ((node as LoadedModel).isLoadedModel) contents.restyle(node as LoadedModel)
  else {
    contents.stale(node as Mesh)
    lights.boundsMoved()
  }
  schedule()
}

/** Only the values of the graph `node`'s material wears were written: written in place into its
 *  entry, drawn at the next frame (`contents.writeValues`); read again as any content where they
 *  cannot be. */
function writtenValues(parts: Parts, node: Object3D) {
  if ((node as Mesh).isMesh && parts.contents.writeValues(node as Mesh)) parts.invalidate()
  else writtenContent(parts, node)
}

/** The row `node` is drawn from, for an owner writing rows by hand (`SceneLink.seat`): none while
 *  it holds none, nor for an instanced mesh, whose rows are its placements', written from its
 *  matrices alone. */
function handSeat(contents: Parts['contents'], node: Object3D) {
  if (isInstancedNode(node)) return null
  const seat = contents.seats.get(node as Mesh)
  return seat && seat.batch.rows && seat.row >= 0 ? seat : null
}

/** The link of a camera outside the scene: a move asks for a frame, nothing else. */
const cameraSceneLink = (invalidate: () => void): SceneLink => ({
  pose: invalidate,
  posed: invalidate,
  structure: () => {},
  content: () => {},
})

/** Gives a camera outside the scene the link that makes its moves redraw; one that already has
 *  a link — a camera inside the scene — keeps its own. */
export function cameraAdopter(invalidate: () => void) {
  const link = cameraSceneLink(invalidate)
  return (camera: Camera) => {
    if (!camera._link) camera._link = link
    return camera
  }
}
