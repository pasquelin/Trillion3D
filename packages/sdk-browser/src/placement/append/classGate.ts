import type { PageRec } from '../../geometry/selection/types.ts'
import { createShadeCensus, type ShadeCensus } from '../../visibility/passes/shadeCensus.ts'
import { tableRows } from '../../materials/table/tableClasses.ts'
import type { ShadeClasses } from '../../visibility/passes/shadePipelines.ts'
import { displacedKeys } from '../../visibility/tessellation/prismFrame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  GRAPHS_REFUSED,
  graphRastersJoined,
  graphsRefused,
} from '../../frame/prepare/lateGraphs.ts'
import { litNeedsOfPages, litNeedsPending } from '../../frame/prepare/surfacePrograms.ts'
import { displacementOn } from '../../modules/displacement/engine.ts'
import { programSwapped } from '../../lighting/deferred/compileLedger.ts'

/**
 * @internal THE ENTRY OF AN OBJECT INTO THE GPU SCENE WAITS FOR ITS RESOLVE CLASSES, as a render proxy is
 * not created while the pipeline states it will draw with still precache. A source joining the
 * session (`joinCatalogued`) has no placement, no caster and no imprint — it is in no table of the
 * visibility, the shadow maps or the surface atlas — until the pipelines of the classes its pages
 * are shaded by are compiled, the image's and the imprints' (`compiledClasses`); then it enters, by
 * the usual way in, and the view is drawn with it. The frames are not held meanwhile: the object
 * does not exist for them, and a mesh that wore something else draws as it did until its new row
 * draws (`../../session/world/seats.ts`, `handOver`).
 *
 * The classes of its graphs are among them. A graph's class is a program over the session's
 * rasters — the cutouts and vertex offsets of the programs its surfaces wear —: a graph whose
 * outputs they do not hold joins them first, the set holding them made aside and swapped in as for a
 * graph the session's surfaces came to wear (`followGraphRasters`) — the object outside the scene
 * meanwhile, no frame held —, and its classes are made over them. An object that
 * brings the first surface that emits or occludes waits for the set that writes that layer too
 * (`joiningClasses`). Where the session tessellates (`displacementOn`), the displaced pipelines of
 * the classes its displaced surfaces draw under are among them: its rows never set back the image's
 * word on the tessellation, which a displaced class still compiling turns off for every displaced
 * surface (`../../visibility/tessellation/ready.ts`). A class a value written in place moves a
 * surface into after the object joined is compiled before its rows carry it, the classes and the
 * record they wore drawn meanwhile
 * (`../../materials/table/materialHold.ts`); an object that joins wearing a record so held waits for
 * the hold to end, then reads the classes its rows carry from then on.
 *
 * The lit programs its surfaces bring beside their classes — a lobe's code, a shading model's, the
 * toon's — are among them too (`litNeedsPending`): the image that shows it is lit by them.
 *
 * A class the device refuses to compile does not keep the object out for ever: it enters, its
 * surfaces unshaded (`dispatchClasses` skips a class that is not compiled), the refusal said
 * once by the frames (`takeRefusals`).
 */
export async function compiledClasses(
  classes: Pick<ShadeClasses, 'of' | 'imprints' | 'displaced'> | undefined,
  keys: readonly number[],
  withImprints: boolean,
  displaced: readonly number[] = [],
) {
  if (!classes) return
  const imprints = withImprints ? classes.imprints() : undefined
  await Promise.allSettled([
    ...keys.flatMap((key) => [
      classes.of(key).prepare(),
      ...(imprints ? [imprints.of(key).prepare()] : []),
    ]),
    ...displaced.map((key) => classes.displaced(key).prepare()),
  ])
}

/**
 * The classes an object joins with (`objectClassesCompiled`): those of its own `joining` keys in the
 * session's set, and the displaced pipelines of its own `own` displaced classes; where it brings the
 * first surface that emits or occludes, the set writing the layer (`withEmissiveAo`), the session's
 * keys with its own and the displaced classes the image tessellates with its own — every class the
 * frame entry that hears it switches to (`askShadeClasses`), which then finds them compiled and holds
 * no frame.
 * @internal Read by classGate.test.ts.
 */
export function joiningClasses(
  vis: Pick<WebgpuPagesRuntime['vis'], 'shadeClasses' | 'shadeCensus' | 'writesEmissiveAo'>,
  joining: Pick<ShadeCensus, 'keys' | 'emits'>,
  displaced: readonly number[],
  own: readonly number[] = [],
) {
  const session = vis.shadeClasses
  if (!session || !joining.emits || vis.writesEmissiveAo)
    return { classes: session, keys: joining.keys, displaced: own }
  const keys = new Set([...(vis.shadeCensus?.keys ?? []), ...joining.keys])
  return {
    classes: session.withEmissiveAo(),
    keys: [...keys],
    displaced: [...new Set([...displaced, ...own])],
  }
}

/** The classes of the opaque `pages` of a source about to join, compiled before it does: those its
 *  rows will carry, as the material table holds them (`tableRows`), its graphs' over the session's
 *  rasters once those hold their cutouts and offsets (`graphRastersJoined`), and the set that writes
 *  the emission layer where it brings the first surface that needs it (`joiningClasses`) — the
 *  material graph's compiler waited for before (`joinWebgpuSource`). A record one of its surfaces
 *  reads that a write in place holds (`../../materials/table/materialHold.ts`) is waited out first,
 *  and again where one came to be held while its classes compiled: its rows never carry values
 *  ahead of a record laid out for the classes worn. `undefined` once they are, else what ended the
 *  wait by name, no class compiled: the session closed, or the device refused a program its graphs
 *  wear (`GRAPHS_REFUSED`) — asked before any hold, which ends on it only at the table's next
 *  `follow`. */
export async function objectClassesCompiled(
  rt: WebgpuPagesRuntime,
  pages: readonly PageRec[],
): Promise<string | undefined> {
  const { vis, gpu } = rt
  for (;;) {
    const device = gpu.device
    if (!vis.shadeClasses || !device) return undefined
    const joining = createShadeCensus(pages, vis.geometryBlocks, vis, tableRows(vis))
    if (graphsRefused(rt, joining.surfaces)) return GRAPHS_REFUSED
    const held = vis.materialTable.holdEnds(joining.surfaces)
    if (held) {
      await held
      continue
    }
    // Its graphs' programs in the rasters first, swapped in: its classes are made over them.
    const ended = await graphRastersJoined(rt, device, joining)
    if (ended) return ended
    // Its own displaced classes where the session tessellates, as the material table's hold waits
    // for them (`sessionClasses`).
    const own = displacementOn(rt) ? [...joining.displaced] : []
    const { classes, keys, displaced } = joiningClasses(vis, joining, displacedKeys(rt), own)
    const lit = litNeedsPending(rt, litNeedsOfPages(rt, pages))
    await Promise.allSettled([compiledClasses(classes, keys, !!rt.surfaceAtlas, displaced), lit])
    // Asked again: one that failed leaves the wait to its stand-in's.
    if (lit) continue
    if (!vis.materialTable.holdEnds(joining.surfaces)) return undefined
  }
}

/**
 * Whether every class of the census, and every displaced class of the scene, is compiled in
 * `classes`, a set the frames switch to — the one writing the emission layer (`withEmissiveAo`), a
 * feedback variant built aside (`../../frame/prepare/feedbackVariant.ts`) —, each not compiled
 * swapped in (`programSwapped`): asked before the session's first image, which waits for it;
 * started after it, no frame waiting — the set in place draws meanwhile, a page's read waits for it
 * (`swapsSettled`), its landing draws the view again (`programLanded`). The set replaces the one in
 * place at the frame entry that finds them all landed: its first frame asks none it holds unmade.
 */
export function classSetLanded(rt: WebgpuPagesRuntime, device: GPUDevice, classes: ShadeClasses) {
  const { gate } = rt.run
  // Every one asked, whatever the others answer: they compile together.
  let ready = true
  for (const key of rt.vis.shadeCensus?.keys ?? NO_KEYS)
    ready = programSwapped(device, classes.of(key), gate) && ready
  for (const key of displacedKeys(rt))
    ready = programSwapped(device, classes.displaced(key), gate) && ready
  return ready
}

/** No class key: a scene with no census yet. */
const NO_KEYS: readonly number[] = []
