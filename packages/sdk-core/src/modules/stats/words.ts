/**
 * The words of the stats panel: a label and a one-sentence hint (what it is; what raises it) for
 * every row, summary figure and tab, in English. A page translates by passing `StatsWords`.
 */

/** A page's translations: any label or hint it gives replaces the English one. */
export type StatsWords = Partial<Record<string, { label?: string; hint?: string }>>

const word = (label: string, hint: string) => ({ label, hint })

/** The English words by key; a key is a row's (`gpu.<stage>`, `cpu.<stage>` for a stage of `WEBGPU_STAGES`, `shadows.<counter>`,
 *  `memory.screen`, `scene.drawCalls`), a summary figure's (`summary.…`), a tab's (`tab.<id>`) or a GPU
 *  pass's (`pass.<short name>`: the label without its `Trillion3D ` prefix and trailing ` v<digits>`,
 *  `.`, `_` and `-` read as spaces, so `Trillion3D temporal update history` is `temporal update history`
 *  and `pagedShadow.projection` is `pagedShadow projection`). */
const STATS_WORDS: Record<string, { label: string; hint: string }> = {
  'tab.page': word(
    'All worlds',
    'How busy every world and view of the page keeps the GPU and the main thread, as a share of each second; shown only on a page of several worlds or views.',
  ),
  'tab.gpu': word('GPU', 'Where the graphics processor spends the image, stage by stage.'),
  'tab.cpu': word(
    'CPU',
    "Where the engine spends the CPU time of an image, as means over the last second; the header's CPU figure is the main thread's whole frame. More work per frame raises it.",
  ),
  'tab.shadows': word(
    'Shadows',
    "The shadow passes and their page counters, the last frame's; their time is part of the GPU time.",
  ),
  'tab.memory': word('Memory', 'The GPU memory the engine holds, by kind.'),
  'tab.scene': word('Scene', 'What the cut selected and drew, and the geometry pool.'),
  'tab.why': word(
    'Why',
    'Why each image was drawn or held, what moved, how far the main view has settled, and what the instruments cost; the engine records it while the panel is open.',
  ),
  'page.gpuBusy': word(
    'GPU busy',
    "Share of each second the page's worlds and views keep the GPU busy; past 100 % their GPU times overlap and the GPU holds the frame.",
  ),
  'page.cpuBusy': word(
    'CPU busy',
    "Share of each second the page's worlds keep the main thread busy; they share one main thread, so it adds up.",
  ),
  'page.view': word(
    'view {n}',
    "GPU time of the last image of a view beside the main one, and its share of the world's frame.",
  ),
  'profile.cpuFrame': word(
    'CPU frame',
    'Main-thread time of the animation-frame callbacks of a frame, as median / 95th percentile over the last second; only with ?profile.',
  ),
  'profile.pageHooks': word(
    'Page hooks',
    "Time of the page's own frame hooks in a frame, as median / 95th percentile over the last second; only with ?profile.",
  ),
  'profile.engineCpu': word(
    'Engine CPU',
    "The engine's whole-image CPU time, as median / 95th percentile over the last second; only with ?profile.",
  ),
  'profile.workerStep': word(
    'Physics worker step',
    "The physics worker's slowest fixed step of a tick, as median / 95th percentile over the last second; only with ?profile.",
  ),
  'shadows.included': word(
    'included in GPU',
    'These times are already inside the GPU total: never add them to it.',
  ),

  'summary.frame': word(
    'Frame',
    'Mean time between two displayed images over the last second, the inverse of the rate; rises when either processor takes longer than a refresh.',
  ),
  'summary.gpu': word(
    'GPU',
    'Mean GPU time of an image over the last second; rises with pixels, lights and geometry drawn.',
  ),
  'summary.cpu': word(
    'CPU',
    'Mean main-thread time of a frame over the last second; rises with the work sent to the GPU.',
  ),
  'summary.wait': word(
    'Beyond',
    "The mean frame less the busier processor's mean, the two processors running side by side: a difference, never a measured wait — it holds the wait for the next refresh and any device work between images.",
  ),
  'summary.toNext': word(
    'One refresh sooner',
    'The time the processor that holds the frame must give up for its images to land one refresh sooner, and the rate they would then reach.',
  ),
  'summary.bound': word(
    'Limited by',
    "What held the frame over the last second: the processor whose time set how many refreshes a typical image stayed on screen, or the display's pacing when neither did.",
  ),
  'summary.screen': word(
    'Screen {hz} Hz',
    "How long each image stays on screen, counted in the display's refreshes: 1 is every refresh, more means images are late.",
  ),
  'summary.screenValue': word(
    '1 image / {n} refreshes',
    'The refreshes a typical image of the last second stayed on screen.',
  ),
  'summary.screenShare': word(
    '{share} % of images in {n} refreshes',
    "One bucket of the screen distribution: its share of the last second's images.",
  ),
  'summary.screenShareOrMore': word(
    '{share} % in {n} or more',
    'The last bucket of the screen distribution: its share of the images, at that many refreshes or more.',
  ),
  'summary.gpuIdle': word(
    'GPU idle',
    'Mean time the GPU sat idle before an image over the last second, at most: the work timed between the images left out, work nobody timed counted in; rises when the CPU feeds it late.',
  ),
  'summary.mainView': word('main view', "The first world the page made, the page's main view."),
  'summary.world': word('world', 'A world of the page other than the main view.'),
  'summary.budget': word(
    'budget',
    'The time one display refresh allows a frame; the dashed line of the graph.',
  ),
  'panel.label': word('Statistics', 'The profiler overlay.'),
  'panel.hint': word('Click: compact · drag: move · key ` / ²', 'The header line gestures.'),
  'unit.fps': word(
    'fps',
    'Images shown a second, at the last image shown: 1000 over its time from the image shown before it, never a mean.',
  ),
  'summary.cpuShort': word('CPU', 'The main thread time of a frame.'),
  'summary.gpuShort': word('GPU', 'The graphics processor time of an image.'),
  'summary.clock': word(
    'Image and time',
    "The image shown: its number in the world, and its time since the world started (minutes:seconds.milliseconds). A screenshot of the page carries it: the image's record in the data is found by it.",
  ),
  'summary.camera': word(
    'Camera',
    "Where the camera the image is seen through stands, x y z in metres, as the page sets it; the panel's JSON and its snaps keep every digit.",
  ),
  'summary.rotation': word(
    'Rotation',
    "How the camera is turned, x y z in radians, as the page sets it, its order said beside when not XYZ; the panel's JSON and its snaps keep every digit.",
  ),
  'row.max': word('max', 'The highest value in the last second.'),
  'row.reached': word(
    '{n} ≥ {target} ✓',
    'The count has reached what it must; it goes on counting past it.',
  ),
  'summary.held': word(
    'held',
    'No new frame in the last second: nothing moved, the image is redisplayed.',
  ),
  'summary.last': word(
    'last',
    "The GPU time shown is an earlier image's: the device has not sampled a newer one yet.",
  ),
  'summary.still': word(
    'Still view',
    'Every frame of the last second held its image: nothing was drawn, so nothing was timed.',
  ),
  'summary.stillValue': word(
    'nothing drawn',
    "'Measure the still pose' draws every still image again while on, so its cost is timed.",
  ),
  'summary.stillMeasured': word(
    'still measured',
    'The still pose is measured: every image the view would hold is drawn again (reason forced).',
  ),
  'summary.paused': word(
    'paused',
    'The display is paused: the figures stay as they stood, the instruments read on.',
  ),
  'detail.median': word(
    'p50 {p50} ms = {n} × {refresh} ms',
    "The median interval on the display's grid: whole refreshes times the refresh.",
  ),
  'detail.held': word('held {n}', 'Frames of the window that drew no image.'),
  'detail.stutters': word('stutters {n}', 'Intervals past 50 ms and twice the median.'),
  'detail.samples': word(
    'sampled {n} · dropped {d}',
    'The images the GPU timer sampled over the window, and the samples given up unread.',
  ),
  'detail.gpuClock': word('GPU timer {us} µs', "The GPU timer's step, found from its timestamps."),
  'detail.cpuClock': word(
    'CPU clock {us} µs',
    "The CPU clock's step: 5 µs cross-origin isolated, else 100 µs.",
  ),

  'why.strip': word(
    'Images',
    "One cell per image of the main view on the graph's time axis, each under the point of its quarter second, coloured by its verdict, a quarter second no new image reached hatched; a top mark on an image the still pose's measurement forced, a foot mark on one that names a cause. Point at a cell to name that image, and to read a recent one in the Why tab.",
  ),
  'strip.none': word(
    'no image',
    "A quarter second in which no new image of the main view reached the panel's read: the display showed the previous one. The next read may carry two slots' images: the strip places images by the read that brought them, not yet by their own time.",
  ),
  'why.forced': word('forced', "An image drawn again by the still pose's measurement."),
  'why.caused': word('causes', 'An image that names what moved since the view kept one.'),
  'why.roles': word(
    'Images by view',
    "The images read since the window was reset, by the view's role: the main view, the page's views, the engine's own (a mirror, the marked depth, a sky face), a capture.",
  ),
  'why.frames': word(
    'Frames read',
    "The first and last image the reader recorded since the window was reset, by the record's own numbers.",
  ),
  'why.verdicts': word(
    'Verdicts',
    "What became of the chosen view's images: drawn, or held and why; a verdict no image had is greyed.",
  ),
  'why.reasons': word(
    'Unsettled',
    'The work still unsettled when the hold decided, over the images (an image may name several); a name no image had is greyed.',
  ),
  'why.terms': word(
    'Every-image terms',
    'The term that drew a quiet view again, over the images it drew; a term no image had is greyed.',
  ),
  'why.causes': word(
    'Causes',
    'What moved a revision or asked an image, over the images (an image may name several); a cause no image had is greyed.',
  ),
  'why.heldEmpty': word(
    'Held empty',
    "The main view's images that drew nothing since its session opened, the image before left on screen, by the answer the device still owed; an answer that held none is greyed.",
  ),
  'why.heldOn': word(
    'Held on now',
    "The answer the main view's image is held empty on now; none when it is drawn or held still.",
  ),
  'why.programsAskedLate': word(
    'Programs asked late',
    'Compiles the device was asked since the first image was shown, each a wait an image may be held on, a group of programs asked together counted once; the last one named.',
  ),
  'why.imagesCut': word(
    'Images cut',
    "Images of the session's views sent in parts since it opened, so that no command buffer holds the GPU past the system's watchdog: an image whose distance field is composited whole, or whose shadow maps fill a cache that holds no frame of its view's. A world settled in every view cuts none, but under a debug setting of the field that composites it whole at each turn.",
  ),
  'why.imageCutParts': word(
    'Parts of images cut',
    'The parts the queue took of the images cut, a submit each: less the images cut, the submits the cuts added.',
  ),
  'why.sinceChange': word(
    'Since the change',
    'Images since the main view last changed, against the images its temporal history takes to forget the view before; greyed when the last window compared none (a view moving or held).',
  ),
  'why.history': word(
    'History',
    "Images the temporal history accumulated, against the images it fills with at the end of the jitter's cycle; greyed when the last window compared none.",
  ),
  'why.panelCost': word(
    'Panel, ms a second',
    "The panel's own main-thread time reading and drawing over the last second, ms per second.",
  ),
  'why.instrumentCpu': word(
    'Instruments, CPU',
    "The time instrument's own main-thread time per frame (its rows, its samples, its reads): the CPU tab's Instruments row.",
  ),
  'why.instrumentGpu': word(
    'Instruments, GPU',
    "The GPU passes the instruments add per frame (the diagnostic stage): the GPU tab's Instruments row.",
  ),
  'verdict.drawn': word('drawn', 'A new image was drawn and shown.'),
  'verdict.still': word('still', 'Held: the image before, shown again to the bit.'),
  'verdict.heldOnAnswer': word(
    'heldOnAnswer',
    'Held on an answer the device still owes: a program compiling, a buffer.',
  ),
  'verdict.targetsAwaited': word(
    'targetsAwaited',
    'Held on targets the device has not granted yet.',
  ),
  'verdict.swapped': word('swapped', 'Drawn into targets made aside and swapped in.'),
  'verdict.noiseFinal': word(
    'noiseFinal',
    "The last image of a view's establishment, drawn at the noise's canonical phase before the view holds.",
  ),
  'verdict.withheld': word(
    'withheld',
    'Drawn and not shown: before the view has loaded, or while a load waits on slow streaming.',
  ),
  'verdict.notDrawn': word(
    'notDrawn',
    'Asked and not drawn: the cut did not run, a target was missing or the encode failed; the image before stays, and the next frame asks again.',
  ),
  'verdict.drawnOwed': word(
    'drawnOwed',
    'Drawn for the slot the frame pace gives it, a refresh or more later: shown at that slot, or dropped unshown.',
  ),
  'role.main': word('main view', "The world's main view."),
  'role.pageView': word('page view', 'A view the page added (`world.addView`).'),
  'role.planarReflection': word(
    'planar reflection',
    "A planar mirror's view, drawn beside the main one.",
  ),
  'role.markedDepth': word('marked depth', 'The marked depth view, drawn beside the main one.'),
  'role.skyFace': word('sky face', "A face of the sky meshes' cube, drawn beside the main one."),
  'role.aside': word('capture', 'A view drawn aside: a capture.'),
  'image.frame': word(
    'Image',
    "The image the rows below read: the one under the pointer on the strip, else the last; its session's image number.",
  ),
  'image.view': word('View', "The view's role and its place among the views of that role."),
  'image.verdict': word('Verdict', 'What became of the image.'),
  'image.because': word(
    'Drawn because',
    'The one reason the hold drew it by; none for a held image.',
  ),
  'image.reasons': word('Unsettled', 'The work still unsettled when the hold decided.'),
  'image.term': word('Term', 'The term that draws a quiet view every image and drew this one.'),
  'image.causes': word('Causes', 'What moved since the view kept an image, by origin.'),
  'image.answer': word('Held on', 'The answer the image was held on; none for a drawn image.'),
  'image.retryInMs': word(
    'Retry in',
    'Held on targets refused: the milliseconds before the refused size is asked again.',
  ),
  'image.notDrawn': word(
    'Not drawn',
    'Asked and not drawn, why: its cut did not run (tablesHeld), a target was missing, its encode failed, the root cover was not resident, nothing was submitted, or it was drawn for its slot and dropped before it (owedDropped).',
  ),
  'image.intervalMs': word('Interval', 'The time the image stayed on screen.'),
  'image.refreshes': word('Refreshes', 'The whole display refreshes the image stayed on screen.'),
  'image.bound': word(
    'Bound by',
    "What set its refreshes: the GPU, the CPU or the display's pacing.",
  ),
  'bound.gpu': word('GPU', "The graphics processor's time set it."),
  'bound.cpu': word('CPU', "The main thread's time set it."),
  'bound.pacing': word(
    'display pacing',
    "Neither processor: the display's refresh, the page or a frame cap set it.",
  ),
  'image.cpuMs': word('CPU', "The frame's main-thread time."),
  'image.gpuMs': word('GPU', "The image's GPU time; none when the timer did not sample it."),
  'image.outsideMs': word(
    'Outside the image',
    'The GPU passes submitted beside the image in its frame; copies alone read nothing.',
  ),
  'image.waitMs': word(
    'Beyond',
    'The interval less the busier processor: a difference, never a measured wait — it holds the wait for a refresh and any device work between images.',
  ),
  'image.toNextRefreshMs': word(
    'One refresh sooner',
    'The time the bound processor must give up for the image to land one refresh sooner.',
  ),

  'control.every': word(
    'GPU timed',
    'How often the GPU timer reads an image: 1 in {every} by default, the lightest; 1 in 3 or every image times more of them, each at a timer query and a readback.',
  ),
  'control.everyImage': word(
    'every image',
    'Every image is timed on the GPU: the most samples, at a timer query and a readback each image.',
  ),
  'control.everyN': word('1 in {n}', 'One image in {n} is timed on the GPU.'),
  'control.everyAuto': word(
    'Auto',
    "Now {cadence}: the panel's own sampling, none chosen — 1 in {every} while the details window is closed, every image while it is open, so its tables time each pass.",
  ),
  'control.still': word(
    'Measure the still pose',
    'While on, every image the view would hold is drawn again, so the still pose is timed; each such image is a new TAA sample (reason forced). It costs a whole image each frame.',
  ),
  'control.actions': word(
    'Actions',
    'What the display does with what is read: pause it, start the window again, download it.',
  ),
  'control.pause': word(
    'Pause',
    'Freezes the figures shown; the instruments read on, and the strip still answers the pointer.',
  ),
  'control.capture': word(
    'Capture',
    "A snap of the next image, or a series of them over a time: each picture with its record, in one zip named by the first image's number and time.",
  ),
  'control.snap': word(
    'Snap',
    'Takes the next image the view shows, at the definition chosen beside, and its record — its number and time, its metrics, why it was drawn, its time on each processor, the report shown — in one zip: a PNG and a JSON of the same name. While the view loads it waits for its first image shown; pressed again, it stops.',
  ),
  'control.definition': word(
    'Definition',
    "The height of the pictures a snap or a series takes, and of a record's video, the view's aspect kept (720p by default: to see, not to read a pixel); native, the canvas's own.",
  ),
  'definition.native': word('native', "The canvas's own size, every pixel drawn."),
  'control.series': word(
    'Series',
    'Takes a picture of the view at the cadence chosen below, for the time chosen, each with its record; then one zip: the PNGs and index.json, the records grouped by image in time order. At every image, it records a video instead, each image a frame. Pressed again, it stops: the zip is made of what it took. Past {most} pictures, or {frames} images of video, it stops and says so.',
  ),
  'control.seriesRow': word('Series', 'How often the series takes a picture, and for how long.'),
  'control.seriesEvery': word(
    'Every',
    'How often the series takes a picture; every image records a video, each image a frame of it.',
  ),
  'control.seriesFor': word('For', 'How long the series runs, or until it is stopped.'),
  'series.every': word('every {s} s', 'The time between two pictures of the series.'),
  'series.for': word('for {s} s', 'How long the series runs.'),
  'series.everyImage': word(
    'every image (video)',
    "Every image the view draws, each a frame of a video (record.webm, or record.mp4 where the browser encodes no WebM), its number and time shown in the frame's corner, the key to its record in index.json; the first one also as a PNG.",
  ),
  'series.untilStopped': word(
    'until stopped',
    'The series runs until its button is pressed again.',
  ),
  'series.running': word(
    '⏹︎ {n} · {time}',
    'The pictures taken and the time since the first. Press to stop: the zip is made of what it took.',
  ),
  'series.loading': word(
    '⏳︎ load · {time}',
    'The view still loads: it draws its images and withholds them from the screen. The series begins at the first one shown, {s} s at most from the first withheld; pressed again, it stops.',
  ),
  'snap.running': word('⏳︎ snap', 'The snap waits for the next image the view shows.'),
  'snap.loading': word(
    '⏳︎ load · {time}',
    'The view still loads: it draws its images and withholds them from the screen. The snap takes the first one shown, {s} s at most from the first withheld; pressed again, it stops.',
  ),
  'snap.saving': word('⏳︎ zip', 'The image is taken: its zip is being made, saved once made.'),
  'series.saving': word(
    '⏳︎ {n} · zip',
    'The images ended: their zip is being made, saved once made.',
  ),
  'capture.cut': word(
    'Cut at {kept} images · {time}',
    'The capture was cut short of what it was asked, its zip saved all the same: {why}.',
  ),
  'capture.cut.most': word(
    'it reached the most it keeps',
    'A series keeps so many pictures at most, a record so many images: past them it ends.',
  ),
  'capture.cut.stall': word(
    'no image was drawn for {s} s (the page hidden, or the view held)',
    'The view drew nothing for that long: the capture ended with what it had.',
  ),
  'control.resume': word('Resume', 'The figures shown follow the instruments again.'),
  'control.reset': word(
    'Reset',
    'Forgets the images and counts read so far: the window starts again now.',
  ),
  'control.export': word(
    'JSON',
    "Downloads the why and time instruments' windows of the last minute, as the engine gave them, each time window with the options its reader was opened with; the page's address, the world read, the readers' state and what was asked.",
  ),
  'control.role': word(
    'View counted',
    "Which view's images this tab counts: the main view, the page's views, the engine's own (a mirror, a sky face), a capture; among the roles read.",
  ),
  'control.world': word(
    'World',
    "The page's world the panel reads, by its place among the page's worlds (the first made is the main view); every window starts again on the one chosen.",
  ),
  'control.view': word(
    'View',
    'What the world draws: the render, or a view of how the engine works (`world.diagnostic.mode`); a greyed one is not offered here, or the world refused it.',
  ),
  'control.viewUnavailable': word(
    'not drawn here',
    'This engine build does not draw this view yet.',
  ),
  'control.viewRefused': word(
    'refused by this world',
    'The world kept the view it had when this one was asked; the console says why.',
  ),
  'control.freeze': word(
    'Freeze culling',
    'Holds the cut (its levels, HLOD, frustum and occlusion) at the camera of now while the camera moves on (`world.diagnostic.freeze`): stepping aside in the X-ray view shows what it submitted and what it dropped.',
  ),
  'control.systems': word(
    'Systems',
    'Each system of the engine, on or off for this world: a switch turned off writes over the page and the quality, turned back on gives the system back to them; beside each, the GPU time its passes took.',
  ),
  'control.systemCost': word(
    'GPU time',
    "The GPU time the passes of this system took a frame over the last second, from the engine's timer by stage; a dash while the timer is off or its passes drew nothing.",
  ),
  'control.system.lights': word(
    'Lights',
    'The light of the suns and the lamps (`directLights`): off, no light list, no shadow map and no pass of a light; the sky light and the emission alone light the image. Its GPU time counts its lists, its shadow maps, its shafts and its atlases; its light in the lit pass is drawn with the rest.',
  ),
  'control.system.shadows': word(
    'Shadows',
    "The shadows the lights cast (the `shadows` module): off, no shadow map is drawn and every surface is lit as if nothing stood between it and the light. The suns the surface atlas traces through the meshes' fields are the atlas's.",
  ),
  'control.system.bounce': word(
    'Bounced light',
    'The light that bounces and the view probes (the `bounce` module): off, no probe is traced and the surfaces read the sky light alone.',
  ),
  'control.system.surfaceAtlas': word(
    'Surface atlas',
    'The captured surfaces the rays of the bounce and of the reflections read their light from (`surfaceAtlasOn`): off, nothing is captured nor lit, and those rays read no light where they meet a surface.',
  ),
  'control.system.reflections': word(
    'Reflections',
    'The traced reflections (the `reflections` module): off, no ray is traced and the surfaces reflect what the probes hold.',
  ),
  'control.system.cubeCaptures': word(
    'Cube captures',
    'The cubes the rough reflections read (the `cubeCaptures` module): off, no cube is captured.',
  ),
  'control.system.antialiasing': word(
    'Temporal antialiasing',
    'The temporal antialiasing (`temporalAntialiasing`): off, every image is drawn on its own, its edges not smoothed over the images.',
  ),
  'control.system.ambientOcclusion': word(
    'Ambient occlusion',
    'The darkening of the ambient light in corners and creases (the `ambientOcclusion` module).',
  ),
  'control.system.fog': word(
    'Volumetric fog',
    'The volume of the fog lit by the lights, and the fog spheres (the `fog` module); the height fog itself is drawn all the same.',
  ),
  'control.system.atmosphere': word(
    'Atmosphere and clouds',
    'The air and the clouds of the sky (`atmosphereOn`, `cloudsOn`): off, neither is drawn nor tints the light.',
  ),
  'control.system.lightShafts': word(
    'Light shafts',
    'The shafts of light around the sun (`lightShafts`).',
  ),
  'control.system.bloom': word(
    'Bloom',
    'The glow around the bright parts of the image (the bloom part of the `effects` module).',
  ),
  'control.system.motionBlur': word(
    'Motion blur',
    'The blur of what moves across the image (the motion blur part of the `effects` module).',
  ),
  'control.system.depthOfField': word(
    'Depth of field',
    'The blur of what lies before and past the focus (the depth of field part of the `effects` module).',
  ),
  'control.system.localExposure': word(
    'Local exposure',
    'The exposure brought nearer to middle grey region by region (`localExposure`): off, the image is exposed as one.',
  ),
  'control.system.tracedTranslucency': word(
    'Traced translucency',
    'The see-through surfaces drawn by rays (`rayTracedTranslucency`): off, the raster draws them.',
  ),
  'control.system.subsurface': word(
    'Subsurface scattering',
    'The light spread under skin and the like (the `subsurface` module): off, those surfaces are lit as plain ones.',
  ),
  'view.beauty': word('Render', 'The normal image.'),
  'view.xray': word(
    'x-ray',
    'The edges of every triangle the engine submitted, seen through walls: what culling dropped is gone. Freeze culling, then step aside to check.',
  ),
  'view.wireframe': word(
    'wireframe',
    'The edges of every visible triangle, in its surface colour, over the background: no surface shaded.',
  ),
  'view.triangles': word('coloured triangles', 'One solid colour per triangle drawn.'),
  'view.clusters': word(
    'clusters',
    'One colour per cluster, the group of triangles the cut swaps for a coarser one.',
  ),
  'view.lod': word(
    'detail levels',
    'Detail level drawn — blue: full detail, then cyan, green, yellow, red as it gets coarser (red: 8 levels and more).',
  ),
  'view.hlod': word(
    'HLOD',
    "White: the object itself, near. Blue: HLOD 0, the cell's objects batched. Yellow, purple, cyan: HLOD 1, 2, 3, one simple shell per cell, coarser at each level.",
  ),
  'view.voxels': word(
    'voxels',
    'What is drawn as voxels, one colour per level; the triangles in grey.',
  ),
  'view.screen-error': word(
    'screen error',
    'Green: exact. Yellow: near the allowed pixel error. Red: at it.',
  ),
  'view.materials': word('materials', 'One colour per kind of material.'),
  'view.visibility': word('pages seen', 'Green: every page drawn this frame.'),
  'view.texture-mip': word('texture size', 'The texture size each surface reads.'),
  'view.overdraw': word('overdraw', 'How many times each pixel is drawn.'),
  'view.frame-difference': word(
    'frame difference',
    'Black: the pixel did not change since the last frame. Grey to white: it changed, eight times amplified — whatever flickers lights up.',
  ),
  'view.reflections': word(
    'reflections',
    'Only the light the surfaces reflect, from the screen trace and the probes; black where nothing is reflected.',
  ),
  'view.shadows': word(
    'shadows',
    'How much sunlight reaches each surface — white: lit, black: in shadow. No material colour.',
  ),
  'view.lighting': word(
    'lighting',
    'All the light on a white surface: direct, reflected, bounced and ambient. No material colour.',
  ),
  'view.indirect-diffuse': word(
    'indirect light',
    'Only the indirect light (bounces, environment, sky) on a mid-grey surface.',
  ),
  'view.no-temporal-aa': word(
    'no temporal AA',
    'The normal image without temporal accumulation: the raw image of this frame, its aliasing and noise included.',
  ),
  'view.taa-input': word(
    'TAA input',
    'The image the temporal AA receives, jitter on, nothing accumulated: each pixel shows the rendered pixel it falls in — it shimmers from frame to frame.',
  ),
  'view.taa-rejection': word(
    'TAA rejection',
    'How much history each pixel keeps — red: against a change of shading, green: against the stretch of a fast motion, blue: what is kept of both. White: history kept, black: off screen.',
  ),
  'view.taa-validity': word(
    'TAA history',
    'How much history each pixel holds after the update — white: a full history, black: it starts again. Grey: still converging.',
  ),
  'view.taa-flicker': word(
    'TAA flicker',
    "The flicker measure — red: its error, green: how many flickers it counted, blue: the transparents' coverage that cancels it.",
  ),
  'view.taa-shading': word(
    'TAA shading',
    'The shading rejection, white: history kept — red: without the flicker widening, green: with it, blue: spread to the neighbours, what the update applies.',
  ),
  'view.taa-reprojection': word(
    'TAA reprojection',
    "Why the history restarts — red: disoccluded, green: disoccluded and filled with the occluder's motion, blue: off the last screen.",
  ),
  'view.taa-motion': word(
    'TAA motion',
    'The motion the accumulation follows — red: how far the followed vector moves the pixel (full at 16 render pixels), green: a pixel animation, blue: the reprojection edge (white: flat motion).',
  ),
  'view.taa-thin': word(
    'TAA thin geometry',
    'Thin geometry — red: how far the history clamp relaxes, green: a cluster hole region, blue: the coverage history.',
  ),
  'view.taa-material-history': word(
    'TAA history by material',
    "Each material's share of history as grey — white: 1, the full smoothing; black: 0, the current image alone.",
  ),
  'view.surface-atlas-albedo': word(
    'surface atlas: albedo',
    'The atlas of the surface imprints: the colour they captured.',
  ),
  'view.surface-atlas-normal': word(
    'surface atlas: normals',
    'The atlas: the normals the imprints captured.',
  ),
  'view.surface-atlas-depth': word(
    'surface atlas: depth',
    "The atlas: each texel's depth in its imprint, as grey.",
  ),
  'view.surface-atlas-imprints': word(
    'surface atlas: imprints',
    'The atlas: one colour per imprint.',
  ),
  'view.surface-atlas-fill': word(
    'surface atlas: fill',
    'The atlas: green the coarsest level always kept, blue finer pages, black free.',
  ),
  'view.surface-atlas-age': word(
    'surface atlas: age',
    'The atlas: images since each page was captured, white new, blue old.',
  ),
  'view.hair-light-bounds': word(
    'hair: bounds',
    "The hair strands' boxes and shadow frusta over the image.",
  ),
  'view.hair-deep-opacity-maps': word(
    'hair: deep shadows',
    "A hair deep shadow map's depth and layers over the image.",
  ),
  'view.hair-macro-group-screen-rect': word(
    'hair: screen frames',
    'A green frame around the pixels each group of strands covers.',
  ),
  'view.hair-voxels-density': word(
    'hair: voxel density',
    "How many strands each pixel's ray crosses, green to red.",
  ),
  'view.density-volumes-dda-marching': word(
    'volumes: DDA marching',
    "The light through the volume's voxel grid, found by DDA marching; needs a density volume.",
  ),
  'view.density-volumes-sample-marching': word(
    'volumes: sample marching',
    "The light through the volume's voxel grid, found by sample marching; needs a density volume.",
  ),
  'view.density-volumes-sample-majorant': word(
    'volumes: majorant samples',
    "The light through the volume's voxel grid, found by majorant samples; needs a density volume.",
  ),
  'view.density-volumes-sample-max-majorant': word(
    'volumes: max majorant samples',
    "The light through the volume's voxel grid, found by max majorant samples; needs a density volume.",
  ),
  'view.density-volumes-sample-majorant-dda': word(
    'volumes: majorant DDA samples',
    "The light through the volume's voxel grid, found by majorant DDA samples; needs a density volume.",
  ),
  'view.density-volumes-delta-tracking': word(
    'volumes: delta tracking',
    "The light through the volume's voxel grid, found by delta tracking; needs a density volume.",
  ),
  'view.density-volumes-ratio-tracking': word(
    'volumes: ratio tracking',
    "The light through the volume's voxel grid, found by ratio tracking; needs a density volume.",
  ),
  'view.density-volumes-spectral-ratio-tracking': word(
    'volumes: spectral ratio tracking',
    "The light through the volume's voxel grid, found by spectral ratio tracking; needs a density volume.",
  ),
  'view.density-volumes-tracking-majorant-dda': word(
    'volumes: majorant DDA tracking',
    "The light through the volume's voxel grid, found by majorant DDA tracking; needs a density volume.",
  ),
  'view.sampled-lights-overview': word(
    'many lights: overview',
    'The shadow casters view and the caster quality view side by side.',
  ),
  'view.sampled-lights-shadow-casters': word(
    'many lights: shadow casters',
    'What the shadow rays hit at each pixel, one colour per object.',
  ),
  'view.sampled-lights-shadow-caster-quality': word(
    'many lights: caster quality',
    'Red: a shadow caster missing; blue: one in front of the surface.',
  ),
  'view.sampled-lights-complexity-opaque': word(
    'many lights: cost on surfaces',
    'The lights of the cell under the cursor, and a heat map of their sampling cost.',
  ),
  'view.sampled-lights-complexity-hair-strands': word(
    'many lights: cost on hair',
    "The lights' sampling cost on hair strands.",
  ),
  'view.sampled-lights-complexity-front-layer': word(
    'many lights: cost on front layer',
    'The lights on the nearest transparent layer, and a heat map of their cost.',
  ),
  'view.sampled-lights-complexity-volume': word(
    'many lights: cost in fog',
    "The lights' sampling cost in the fog volume.",
  ),
  'view.sampled-lights-complexity-translucent-light-volume': word(
    'many lights: cost in translucency',
    "The lights' sampling cost in the translucent light volume.",
  ),
  'view.subsurface-profiles': word(
    'subsurface profiles',
    "Each pixel's subsurface profile, one colour per profile.",
  ),
  'view.paged-shadow-map-shadow-casters': word(
    'shadow maps: casters',
    'The box of every object whose movement redraws shadow pages.',
  ),
  'view.paged-shadow-map-clipmap-virtual-space': word(
    'shadow maps: sun clipmap',
    "The sun's shadow clipmap in its virtual space.",
  ),
  'view.paged-shadow-map-shadow-factor': word(
    'shadow maps: light reaching',
    'Yellow: lit; dark blue: in shadow.',
  ),
  'view.paged-shadow-map-clipmap-or-mip': word(
    'shadow maps: level read',
    'The shadow level each pixel reads, one colour per level.',
  ),
  'view.paged-shadow-map-virtual-page': word(
    'shadow maps: page read',
    'The shadow page each pixel reads, one colour per page.',
  ),
  'view.paged-shadow-map-cached-page': word(
    'shadow maps: cached pages',
    'Whether the shadow page each pixel reads was kept or redrawn.',
  ),
  'view.paged-shadow-map-ray-count': word(
    'shadow maps: ray count',
    'The shadow rays traced per pixel, green to red.',
  ),
  'view.paged-shadow-map-general-debug': word(
    'shadow maps: occluder distance',
    "The distance to each pixel's shadow occluder, as grey.",
  ),
  'view.paged-shadow-map-dirty-page': word(
    'shadow maps: pages drawn',
    'The shadow pages drawn this image.',
  ),
  'view.paged-shadow-map-gpu-invalidated-page': word(
    'shadow maps: pages invalidated',
    'The shadow pages moving objects invalidated.',
  ),
  'view.paged-shadow-map-merged-page': word(
    'shadow maps: pages merged',
    'The shadow pages whose static layer was merged.',
  ),
  'view.paged-shadow-map-overdraw': word(
    'shadow maps: overdraw',
    'How many times the shadow raster drew each texel.',
  ),
  'view.rect-light-atlas': word(
    'rectangle light atlas',
    "The atlas of the rectangle lights' pictures.",
  ),
  'view.light-profile-atlas': word('light profile atlas', "The atlas of the lights' IES profiles."),
  'view.surface-atlas-direct-stats': word(
    'surface atlas: direct update',
    "Figures of the surface atlas's direct light update.",
  ),
  'view.surface-atlas-indirect-stats': word(
    'surface atlas: indirect update',
    "Figures of the surface atlas's indirect light update.",
  ),
  'view.surface-atlas-direct-lighting-stats': word(
    'surface atlas: lights gathered',
    "The lights the surface atlas's direct update gathers, and its sizes.",
  ),
  'view.surface-atlas-scene-stats': word(
    'surface atlas: counts',
    'Counts of the objects and imprints in the surface atlas.',
  ),
  'view.surface-atlas-primitive-groups': word(
    'surface atlas: object boxes',
    'The box of every object that has surface imprints.',
  ),
  'view.probe-cache-stats': word(
    'probe cache: figures',
    "Update figures of the world's light probes.",
  ),
  'view.view-probe-gather-debug': word(
    'view probes: count',
    'How many view probes, uniform and adaptive.',
  ),
  'view.view-probe-placement': word(
    'view probes: placement',
    'Where the view probes stand, one quad each.',
  ),
  'view.view-probe-traces': word(
    'view probes: rays',
    'The rays of the probe nearest the cursor, coloured by their light.',
  ),
  'view.view-probe-history-frames': word(
    'view probes: history',
    'How many images of bounced light each pixel has gathered — red: its light, green: its contact shadow; full: settled, dark: just started. Blue: the pixel is smoothed with its neighbours meanwhile.',
  ),
  'view.reflection-traces': word(
    'reflection ray',
    'The reflection ray of the pixel under the cursor, with its distance and light.',
  ),
  'view.reflection-stages': word(
    'reflection: stages',
    'Which stage answered each reflection ray — red: the screen, green: the meshes, blue: the scene, cyan: the probe cache, white: the screen past the scene, yellow: nothing met, magenta: unsettled.',
  ),
  'view.reflection-history': word(
    'reflection: history',
    'The state of each pixel’s reflection history — red: restarted, magenta: marked as reflecting a mover, blue: handed on, green: settled; else grey, dark young and white full.',
  ),
  'view.probe-cache-probes': word(
    'probe cache: probes',
    'A sphere at each light probe, coloured by the light it holds.',
  ),
  'view.scene-visualization': word(
    'traced scene',
    'The scene traced from the camera, lit by the surface atlas.',
  ),
  'view.material-properties': word(
    'material under the cursor',
    'The material of the pixel under the cursor, as a table.',
  ),
  'view.view-probe-tile-stats': word(
    'view probes: tiles',
    'The tiles of each integration mode of the view probes.',
  ),
  'viewGroup.geometry': word(
    'Geometry',
    'What the cut drew: its triangles, clusters, detail levels, HLOD, voxels, screen error and pages, seen through or counted.',
  ),
  'viewGroup.materials': word(
    'Materials',
    "The surfaces' materials: their classes, the properties under the cursor, the texture size read, the subsurface profiles.",
  ),
  'viewGroup.lighting': word(
    'Lighting',
    "The light the surfaces receive, whole or term by term, and the atlases of the lights' pictures and profiles.",
  ),
  'viewGroup.temporal': word(
    'Temporal antialiasing',
    'The temporal accumulation: the image it receives, its history and what rejects it, and what changed from one image to the next.',
  ),
  'viewGroup.shadowMaps': word(
    'Shadow maps',
    'The paged shadow maps: the levels and pages each pixel reads, their cache, their casters and their cost.',
  ),
  'viewGroup.surfaceAtlas': word(
    'Surface atlas',
    "The atlas of the meshes' imprints, its light updates, and the scene seen through its light.",
  ),
  'viewGroup.probes': word(
    'Probes',
    "The view probes, the world's probes and the reflection rays: where they stand, what they trace, what they hold.",
  ),
  'viewGroup.sampledLights': word(
    'Sampled lights',
    'The sampled lighting of many lights: the surfaces its shadow rays meet, and what each pixel costs.',
  ),
  'viewGroup.hair': word(
    'Hair',
    'The hair strands: their bounds, deep shadows, screen frames and voxels.',
  ),
  'viewGroup.volumes': word(
    'Volumes',
    "The density volumes' voxel grids, by each way of finding the transmittance through them.",
  ),
  'viewGroup.other': word('Other', 'Views no group of the panel names yet.'),
  'control.state': word(
    'Instruments',
    "The instruments' own state: ok while both read, else what keeps them from reading (loading, a world not drawn yet, a reader missing or failed, a fault).",
  ),
  'reader.ok': word('ok', 'Both instruments read the world.'),
  'reader.opening': word('opening', "The instruments' readers are loading."),
  'reader.closed': word(
    'closed',
    'An instrument is not reading now: it opens as the panel reads it, unfolded on a visible page.',
  ),
  'reader.waiting': word(
    'waiting for world {n}',
    'The world chosen has drawn no frame since: the figures shown are the world before until it draws one.',
  ),
  'reader.missing': word(
    'not in this build: {names}',
    'This engine build has no such instrument; nothing of it is shown.',
  ),
  'reader.failed': word('failed', "An instrument's reader did not open (its family did not load)."),
  'reader.faulted': word('faulted: {message}', 'A read or a draw of the panel threw; it reads on.'),

  'gpu.physics': word(
    'Physics',
    'Rigid and soft body steps on the GPU; rises with the bodies simulated.',
  ),
  'gpu.animations': word(
    'Animations',
    'Skinning and deformation of animated objects; rises with the animated vertices.',
  ),
  'gpu.lights': word(
    'Lights',
    'Preparing the scene lights for the frame; rises with the light count.',
  ),
  'gpu.cutAdoption': word(
    'Cut adoption',
    'Taking in the cut the selection chose; rises when the cut changes much between images.',
  ),
  'gpu.selection': word(
    'Selection',
    'Choosing which clusters to draw by view and detail; rises with the hierarchy nodes tested.',
  ),
  'gpu.transparents': word(
    'Transparents',
    'Drawing see-through surfaces; rises with transparent triangles and layers.',
  ),
  'gpu.residency': word(
    'Residency',
    'Deciding which geometry pages must be in memory; rises while the view changes.',
  ),
  'gpu.hostPages': word(
    'Host pages',
    'Copying page data the CPU streamed to the GPU; rises while new pages arrive.',
  ),
  'gpu.uploads': word(
    'Uploads',
    'Sending data to GPU buffers; rises with dynamic geometry and streaming.',
  ),
  'gpu.textures': word(
    'Textures',
    'Streaming and decoding texture levels; rises while new textures load.',
  ),
  'gpu.encode': word(
    'Encode',
    'Building the commands the raster stage reads; rises with the draw batches.',
  ),
  'gpu.submit': word(
    'Submit',
    'Passes that hand work to the queue; rises with the number of submissions.',
  ),
  'gpu.hiZ': word(
    'Hi-Z',
    'Building the depth pyramid the occlusion test reads; rises with the resolution.',
  ),
  'gpu.geometry': word(
    'Geometry',
    'Rasterising the visibility buffer and writing surfaces; rises with triangles drawn and pixels covered.',
  ),
  'gpu.coplanar': word(
    'Coplanar',
    'Resolving surfaces that lie on the same plane; rises with overlapping decals.',
  ),
  'gpu.surfaceAtlas': word(
    'Surface atlas',
    'Capturing the imprints of the meshes into the atlas the rays read; rises with the pages captured in an image.',
  ),
  'gpu.shadows': word(
    'Shadows',
    'Rendering and projecting shadow pages; rises with the lights that cast and the pages redrawn.',
  ),
  'gpu.lightLists': word(
    'Light lists',
    'Gathering the lights that reach each screen tile; rises with the light count and their reach.',
  ),
  'gpu.bounce': word('Bounce', 'Light bounced between surfaces; rises with the rays traced.'),
  'gpu.reflections': word(
    'Reflections',
    'Reflected images of the scene; rises with reflective pixels and the rays traced.',
  ),
  'gpu.lighting': word(
    'Lighting',
    'Shading every pixel from its surface and the lights; rises with pixels and lights.',
  ),
  'gpu.antialiasing': word('Antialiasing', 'Smoothing edges over time; rises with the resolution.'),
  'gpu.effects': word(
    'Effects',
    'Post-processing such as bloom, exposure and fog; rises with the effects switched on and the resolution.',
  ),
  'gpu.present': word(
    'Present',
    'Resampling and handing the image to the display; rises with the display resolution.',
  ),
  'gpu.outside': word(
    'Outside the image',
    'Work the engine submits beside the images (texture tiles, pages installed, sky captures), timed while the time is read.',
  ),
  'gpu.diagnostic': word(
    'Instruments',
    "Passes a view or an inspection adds to show how the engine works; not the engine's own cost.",
  ),
  'gpu.unclassified': word(
    'Unclassified',
    'Timed passes that no stage names; they are listed so the stages still add up.',
  ),
  'gpu.views': word(
    'Views beside the main one',
    'Each view drawn beside the main image (a page view, a mirror, the marked depth, a sky face): its mean GPU time over its own images, summed; not part of the frame above.',
  ),
  'gpu.untimed': word(
    'Outside timed passes',
    'GPU time of the image no timed pass covers: copies, gaps between passes, timestamp resolves.',
  ),

  'cpu.physics': word(
    'Physics',
    'Stepping the simulation on the main thread; rises with the bodies simulated.',
  ),
  'cpu.animations': word(
    'Animations',
    'Preparing animated objects on the main thread; rises with the animated objects.',
  ),
  'cpu.textures': word(
    'Textures',
    'Feeding the texture streamer on the main thread; rises while new textures load.',
  ),
  'cpu.transparents': word(
    'Transparents',
    'Preparing and drawing see-through surfaces; rises with transparent meshes and layers.',
  ),
  'cpu.cutAdoption': word(
    'Cut adoption',
    'Taking in the cut the selection chose; rises when the cut changes much between images.',
  ),
  'cpu.residency': word(
    'Residency',
    'Deciding and queuing which geometry pages must be in memory; rises while the view changes.',
  ),
  'cpu.uploads': word(
    'Uploads',
    'Sending data to GPU buffers; rises with dynamic geometry and streaming.',
  ),
  'cpu.selection': word(
    'Selection',
    'Dispatching the cluster selection; rises with the hierarchy nodes tested.',
  ),
  'cpu.encode': word('Encode', 'Recording the GPU commands; rises with passes and draw batches.'),
  'cpu.submit': word(
    'Submit',
    'Handing the recorded commands to the queue; rises with the number of submissions.',
  ),
  'cpu.hostPages': word(
    'Host pages',
    'Integrating geometry pages the CPU streamed; rises while new pages arrive.',
  ),
  'cpu.diagnostic': word(
    'Instruments',
    "The frame time instrument's own main-thread work per frame while it is read (its rows, its samples, its reads); not the engine's cost.",
  ),
  'cpu.rest': word(
    'Rest of the frame',
    "The engine's whole-image CPU time that no stage above covers (0 when work outside the image makes the stages exceed it); page scripts, input and layout are not in it.",
  ),

  'shadows.invalidation': word(
    'Invalidation',
    'Marking shadow pages stale after something moved; rises with moving casters.',
  ),
  'shadows.marking': word(
    'Marking',
    'Finding which shadow pages the view needs; rises with the pixels lit by shadowed lights.',
  ),
  'shadows.pageManagement': word(
    'Page management',
    'Allocating and recycling shadow pages; rises with the pages requested.',
  ),
  'shadows.render': word(
    'Render',
    'Drawing the shadow pages that changed; rises with the pages redrawn and the casters in them.',
  ),
  'shadows.projection': word(
    'Projection',
    'Projecting shadow maps onto the image; rises with the shadowed lights and the resolution.',
  ),
  'shadows.lights': word(
    'Shadowed lights',
    'Lights that cast paged shadow maps this frame; the scene count in Scene is all active lights.',
  ),
  'shadows.maps': word('Maps', 'Paged shadow maps this frame; rises with the lights that cast.'),
  'shadows.pagesRequested': word(
    'Shadow pages requested',
    'Shadow pages the frame asked for; rises with the shadowed area on screen.',
  ),
  'shadows.pagesAllocated': word(
    'Shadow pages allocated',
    'Shadow pages newly taken from the pool this frame; rises when the view or lights move.',
  ),
  'shadows.pagesCached': word(
    'Shadow pages cached',
    'Requested shadow pages found already drawn; falls when casters or lights move.',
  ),
  'shadows.pagesRendered': word(
    'Shadow pages rendered',
    'Shadow pages cleared and drawn this frame; rises when casters or lights move.',
  ),
  'shadows.pagesEmpty': word(
    'Shadow pages empty',
    'Pool pages holding nothing, free for the next grant; rises when the shadows ask for less.',
  ),
  'shadows.pagesWpoConsidered': word(
    'Shadow pages with offsets',
    'Cached shadow pages kept under the cull of the offsets allowed on them; rises with the offset materials in view.',
  ),
  'shadows.freePages': word(
    'Shadow pages free',
    'Physical shadow pages left in the pool; falls when more are requested.',
  ),
  'shadows.lodBias': word(
    'Shadow detail bias',
    'How much coarser than asked the shadow maps are drawn; rises when the pool is full.',
  ),
  'shadows.rootsNoted': word(
    'Placements moved',
    'Running total of placement worlds noted moved; its rise per image is the placements a move reached.',
  ),
  'shadows.rootsBoxed': word(
    'Root boxes derived',
    'Running total of root boxes the roots pass derived; the shadow invalidation sees a placement through them.',
  ),
  'shadows.projectionPasses': word(
    'Projection passes',
    'Projection passes this frame, four lights each; rises with the shadowed lights.',
  ),
  'shadows.resolutionBias': word(
    'Shadow resolution bias',
    'Levels the shadows draw coarser than asked because of their pool; 0 is healthy.',
  ),

  'memory.screen': word(
    'Screen images',
    'Targets that depend on the resolution; rises with the render size.',
  ),
  'memory.shadows': word(
    'Shadow pool',
    'The shadow page pool; rises with the shadow quality setting.',
  ),
  'memory.geometry': word(
    'Geometry',
    "The geometry page pool's buffer on the GPU: a slot for each page the scene can hold at once, within its budget (Scene).",
  ),
  'memory.textures': word(
    'Texture pool',
    'The texture pool, fixed for the session; set by the texture budget.',
  ),
  'memory.liveTextures': word(
    'Live textures',
    'Working textures kept apart from the pool; rises with the live textures in the scene.',
  ),
  'memory.other': word(
    'Other resources',
    'GPU memory no kind above names: buffers, history images, caches.',
  ),

  'scene.trianglesSelected': word(
    'Triangles selected',
    'Triangles the cut kept past the view and detail tests; rises with scene detail in view.',
  ),
  'scene.trianglesDrawn': word(
    'Triangles drawn',
    'Triangles drawn once occlusion dropped the hidden ones; rises with visible detail.',
  ),
  'scene.trianglesScene': word(
    'Triangles (scene)',
    'Triangles of the visible meshes in the scene, counted by the page when the frame publishes no selected triangles.',
  ),
  'scene.drawCalls': word(
    'Draw calls',
    'Draw commands sent this frame; rises with the number of batches.',
  ),
  'scene.geometryPages': word(
    'Geometry pages',
    'Geometry pages resident in memory; rises with the detail loaded.',
  ),
  'scene.poolUsed': word(
    'Geometry pool held',
    "Bytes the geometry pool's buffer holds on the GPU: its slots, as many as the scene's pages need within the budget and the device's limits.",
  ),
  'scene.poolCapacity': word(
    'Geometry pool budget',
    'Bytes the geometry pool may hold at most (`geometryPoolBytes`); a scene with fewer pages holds less.',
  ),
  'scene.lights': word('Lights', 'Scene lights that lit the frame.'),
  'scene.tyreMarks': word(
    'Tyre marks',
    "Nodes of the tyre marks the world's vehicles laid that the ring holds (`marksCapacity` at most).",
  ),

  // The GPU passes, by `pass.<short name>`: the label's `Trillion3D ` prefix and version dropped, `._-` as spaces (`statsPassWord`).
  'pass.compose roots': word(
    'compose roots',
    'Computes the world matrix of every placement root from its parents; rises with the number of animated or moving placements.',
  ),
  'pass.compose motion': word(
    'compose motion',
    'Computes how each placement moved since the previous image, for motion vectors; rises with the number of moving placements.',
  ),
  'pass.compose rows': word(
    'compose rows',
    'Computes the world matrices of the placement rows; rises with the number of placements.',
  ),
  'pass.root boxes': word(
    'root boxes',
    'Fits the world box and stretch of every placement root; rises with the number of roots.',
  ),
  'pass.placement tree leaves': word(
    'placement tree leaves',
    "Fits the boxes of the placement tree's leaves; rises with the number of placements.",
  ),
  'pass.placement tree refit': word(
    'placement tree refit',
    "Refits the placement tree's inner boxes after its leaves moved; rises with the number of moving placements.",
  ),
  'pass.DAG selection': word(
    'DAG selection',
    'Walks the geometry graph and selects the detail each view needs; rises with the detail in view.',
  ),
  'pass.cluster measure': word(
    'cluster measure',
    'Measures the longest edge of the clusters whose pages arrived; rises with the pages that arrive.',
  ),
  'pass.HiZ': word(
    'HiZ',
    'Builds the depth pyramid used to hide what is occluded; rises with the render size.',
  ),
  'pass.visibility primary': word(
    'visibility primary',
    'Draws the depth of the occluders so the rest can be tested against it; rises with the occluders in view.',
  ),
  'pass.visibility secondary': word(
    'visibility secondary',
    "Draws the tested half of the geometry against the occluders' depth; rises with the geometry that passed the test.",
  ),
  'pass.raster binning': word(
    'raster binning',
    "Decodes the visible clusters, sorts them into the draw batches of the hardware raster and lists the software raster's; rises with the clusters in view.",
  ),
  'pass.raster occluder depth': word(
    'raster occluder depth',
    "Software raster of the occluders' depth, a group of lanes to a cluster; rises with the small occluding triangles.",
  ),
  'pass.raster tested depth': word(
    'raster tested depth',
    'Software raster of the depth of the tested geometry; rises with the small triangles tested.',
  ),
  'pass.raster identifiers': word(
    'raster identifiers',
    'Software raster of the surface identifiers, on a device without the 64-bit atomic maximum; rises with the small triangles drawn.',
  ),
  'pass.raster occluder hiz': word(
    'raster occluder hiz',
    "Writes the occluders' depth of the visibility buffer into the depth pyramid's first level; rises with the render size.",
  ),
  'pass.raster resolve': word(
    'raster resolve',
    'Writes the surface identifiers of the visibility buffer into the image the materials read; rises with the render size.',
  ),
  'pass.raster depth export': word(
    'raster depth export',
    "Writes the scene's depth attachment from the depth pyramid's first level; rises with the render size.",
  ),
  'pass.empty surfaces': word(
    'empty surfaces',
    'Clears the surface images when the image draws no material; small and fixed.',
  ),
  'pass.material bins and shading': word(
    'material bins and shading',
    "Sorts pixels by material and shades each material's bin; rises with the materials and pixels in view.",
  ),
  'pass.material surfaces': word(
    'material surfaces',
    'Clears the surface and feedback images before the materials are shaded; rises with the render size.',
  ),
  'pass.texture feedback reduce': word(
    'texture feedback reduce',
    'Reduces which texture tiles the image asked for; rises with the textures in view.',
  ),
  'pass.texture eviction queue': word(
    'texture eviction queue',
    "Ranks the texture tiles to give up when the pool is full; rises with the pool's size.",
  ),
  'pass.transparents': word(
    'transparents',
    'Draws the transparent surfaces layer by layer; rises with the transparent surfaces in view.',
  ),
  'pass.blend companion': word(
    'blend companion',
    'Draws the companion image of the dual blend; rises with the transparent surfaces in view.',
  ),
  'pass.translucency modulation': word(
    'translucency modulation',
    'Draws the layers that multiply what is behind them; rises with those layers in view.',
  ),
  'pass.translucency compose': word(
    'translucency compose',
    'Composes the translucent layers onto the image; rises with the render size.',
  ),
  'pass.distortion': word(
    'distortion',
    'Accumulates the refraction of the transmissive surfaces; rises with their number and size on screen.',
  ),
  'pass.distortion apply': word(
    'distortion apply',
    'Applies the accumulated refraction to the image; rises with the render size.',
  ),
  'pass.transparent compaction': word(
    'transparent compaction',
    'Compacts the visible transparent draws; rises with the transparent geometry.',
  ),
  'pass.transparent occlusion': word(
    'transparent occlusion',
    'Tests the transparent geometry against the depth; rises with the transparent geometry.',
  ),
  'pass.blend order and expansion': word(
    'blend order and expansion',
    'Orders and expands the transparent surfaces for blending; rises with the transparent surfaces in view.',
  ),
  'pass.display mask': word(
    'display mask',
    'Builds the mask of the pixels the display filter acts on; rises with the render size.',
  ),
  'pass.display filter': word(
    'display filter',
    'Applies the display filter over the image; rises with the render size.',
  ),
  'pass.transparent front': word(
    'transparent front',
    "Keeps the transparents' front surface the reflections trace against; rises with the render size.",
  ),
  'pass.particle draw': word(
    'particle draw',
    'Draws the particles; rises with the particles alive and the area they cover.',
  ),
  'pass.light tiles': word(
    'light tiles',
    'Builds the per-tile light lists; rises with the lights and the render size.',
  ),
  'pass.bounce': word(
    'bounce',
    'Updates the bounced light: marks the cells in view, writes the table and refreshes the probes; rises with the lit cells in view.',
  ),
  'pass.proxy pose': word(
    'proxy pose',
    'Poses the proxies of the deformed placements for the reflections and the bounce; rises with the deformed placements.',
  ),
  'pass.reflections': word(
    'reflections',
    'Reduces the depth pyramid for the reflections; rises with the render size.',
  ),
  'pass.reflection trace': word(
    'reflection trace',
    'Classifies the screen tiles and traces the reflections through the screen; rises with the reflective pixels.',
  ),
  'pass.reflection scene': word(
    'reflection scene',
    'Traces the rays the screen could not answer through the scene; rises with the reflective pixels the screen missed.',
  ),
  'pass.reflection clear': word(
    'reflection clear',
    'Empties the reflection image where no ray is traced; rises with the render size.',
  ),
  'pass.reflection own rays': word(
    'reflection own rays',
    'Traces a ray of its own for each pixel on the outlines of what a sharp reflection shows, where a ray stands for a block of pixels; rises with those outlines.',
  ),
  'pass.reflection resolve': word(
    'reflection resolve',
    'Reuses the rays of neighbouring pixels to fill the reflection image; rises with the reflective pixels.',
  ),
  'pass.reflection temporal': word(
    'reflection temporal',
    'Accumulates the reflections of earlier images to clean the image; rises with the reflective pixels.',
  ),
  'pass.reflection bilateral': word(
    'reflection bilateral',
    'Filters the noisy or new reflections with their neighbours and writes the reflection image; rises with the reflective pixels.',
  ),
  'pass.reflection keep depth': word(
    'reflection keep depth',
    'Keeps the opaque depth for the next image reflections; rises with the render size.',
  ),
  'pass.particles': word(
    'particles',
    "Simulates the particles' step; rises with the particles alive.",
  ),
  'pass.tile classification': word(
    'tile classification',
    'Sorts the screen tiles by the kind of surface they hold, so that each is lit by the program it needs; rises with the render size.',
  ),
  'pass.surface colour': word(
    'surface colour',
    "Writes every pixel's first colour: the background, the surfaces shown as they are and the emission; rises with the render size.",
  ),
  'pass.sun light': word(
    'sun light',
    "Adds the sun's and the other directional lights, with their shadows, to the surfaces; rises with the lit pixels and the lights.",
  ),
  'pass.local lights': word(
    'local lights',
    "Adds the lamps of each pixel's cell of the light grid to the surfaces; rises with the lit pixels and the lights that reach them.",
  ),
  'pass.indirect light': word(
    'indirect light',
    "Adds the environment's and the sky's light, the bounced light, the reflections and a thin surface's back; rises with the lit pixels.",
  ),
  'pass.height fog': word(
    'height fog',
    'Lays the fog, the fog spheres and the haze of the air over the lit image; rises with the render size.',
  ),
  'pass.as is share seed': word(
    'as is share seed',
    'Seeds the share of the image kept as it is by the temporal resolve; rises with the render size.',
  ),
  'pass.temporal dilate velocity': word(
    'temporal dilate velocity',
    "Finds each pixel's closest surface and its motion for the temporal antialiasing; rises with the render size.",
  ),
  'pass.temporal decimate history': word(
    'temporal decimate history',
    "Reprojects the earlier images' small histories onto this image; rises with the render size.",
  ),
  'pass.temporal detect thin geometry': word(
    'temporal detect thin geometry',
    'Finds the thin geometry the history must keep; rises with the render size.',
  ),
  'pass.temporal reject shading': word(
    'temporal reject shading',
    'After measuring which pixels flicker from one image to the next, measures where the history no longer matches the image and must be dropped; rises with the render size.',
  ),
  'pass.temporal spatial anti aliasing': word(
    'temporal spatial anti-aliasing',
    'Smooths the edges of the pixels whose history was dropped; rises with the render size.',
  ),
  'pass.temporal hold places': word(
    'temporal hold places',
    'Finds where the bed seen through water touches an object or a layer, so that its edge stays in place; runs only where such water is drawn, and rises with the render size.',
  ),
  'pass.temporal update history': word(
    'temporal update history',
    'Blends the image into the history to smooth the edges; rises with the history size.',
  ),
  'pass.temporal resolve history': word(
    'temporal resolve history',
    'Brings a history larger than the display down to it; rises with the display size.',
  ),
  'pass.temporal resolve display layers': word(
    'temporal resolve display layers',
    "Brings the display layers' history down to the display; rises with the display size.",
  ),
  'pass.exposure': word(
    'exposure',
    "Meters the image's brightness and updates the automatic exposure; small and fixed.",
  ),
  'pass.scene downsample': word(
    'scene downsample',
    'Builds the chain of ever smaller copies of the image read by the bloom and the local exposure; rises with the render size.',
  ),
  'pass.local exposure': word(
    'local exposure',
    'Adapts the exposure region by region; rises with the render size.',
  ),
  'pass.bloom': word(
    'bloom',
    'Spreads the bright parts of the image into a glow; rises with the render size.',
  ),
  'pass.outline': word(
    'outline',
    'Scans and draws the outlines of the selected objects; rises with the render size and the outlines asked.',
  ),
  'pass.HDR composition': word(
    'HDR composition',
    'Composes the final image from the lit image and the effects; rises with the render size.',
  ),
  'pass.HDR composition + present': word(
    'HDR composition + present',
    'Composes the final image and presents it to the screen in one pass; rises with the render size.',
  ),
  'pass.direct present': word(
    'direct present',
    'Draws the image straight to the screen; rises with the render size.',
  ),
  'pass.view present': word(
    'view present',
    "Draws the image into a view of the page; rises with the view's size.",
  ),
  'pass.guides': word('guides', 'Draws the guides over the image; rises with the guides shown.'),
  'pass.guide grid': word(
    'guide grid',
    "Draws the guides' ground grids over the image; rises with the ground they cover on the screen.",
  ),
  'pass.x ray': word(
    'x ray',
    'Draws the edges of the x-ray view over the lit image; rises with the render size.',
  ),
  'pass.mesh edges': word(
    'mesh edges',
    'Draws the edges of the triangles the image shows over it, the wireframe view’s or those laid over the view; rises with the triangles drawn and the display size.',
  ),
  'pass.frame difference': word(
    'frame difference',
    'Shows the image against the one before it; rises with the render size.',
  ),
  'pass.see through background': word(
    'see through background',
    'Lays the background of the see-through views before their transparents; rises with the render size.',
  ),
  'pass.capture emission and occlusion': word(
    'capture emission and occlusion',
    'Captures the emission and occlusion layer of the surfaces; rises with the render size.',
  ),
  'pass.texture mips': word(
    'texture mips',
    'Builds the smaller levels of the textures just loaded; rises with the textures uploaded.',
  ),
  'pass.deformation': word(
    'deformation',
    'Deforms the geometry of the deformed placements; rises with their vertices.',
  ),
  'pass.animation banks': word(
    'animation banks',
    'Plays the animation banks of the crowds; rises with the animated instances.',
  ),
  'pass.pagedShadow': word(
    'pagedShadow',
    'Any pass of the paged shadow maps: render, clear, projection and merge of the shadow pages; rises with the shadowed lights and the pages they need.',
  ),
  // The members of the families of passes (`passLabels.ts`), each its own words.
  'pass.pagedShadow castDiff': word(
    'paged shadow map caster changes',
    'Finds the shadow casters that moved, appeared or left since the last image, so only their pages are drawn again; rises with the casters.',
  ),
  'pass.pagedShadow marking': word(
    'paged shadow map page marking',
    'Marks the shadow pages the visible pixels need, light by light; rises with the render size and the shadowed lights.',
  ),
  'pass.pagedShadow markLayers': word(
    'paged shadow map page marking, transparent layers',
    'Marks the shadow pages the transparent surfaces and the thin water need, each layer drawn; one image in eight, the pages it asked held in the others; rises with the render size, the layers over one another and the shadowed lights.',
  ),
  'pass.pagedShadow pageMapping': word(
    'paged shadow map page mapping',
    'Gives each marked shadow page a place in the page pool, keeping the cached ones; rises with the pages marked.',
  ),
  'pass.pagedShadow afterRaster': word(
    'paged shadow map after raster',
    'Updates the page tables once the pages are drawn: what is cached, what is drawn; rises with the pages.',
  ),
  'pass.pagedShadow filterable': word(
    'paged shadow map filterable pages',
    'Prepares the drawn pages for filtered reads by the soft shadows; rises with the pages drawn.',
  ),
  'pass.pagedShadow invalidateCastPages': word(
    'paged shadow map page invalidation',
    'Marks the cached pages that the moved casters touch as stale, so they are drawn again; rises with the moving casters.',
  ),
  'pass.pagedShadow occlusion build': word(
    'paged shadow map occlusion pyramid',
    'Builds the depth pyramid of the drawn pages that the second cull tests the casters against; rises with the pages.',
  ),
  'pass.pagedShadow projection': word(
    'paged shadow map projection',
    'Projects the shadow pages onto the image: the shadow mask of each light; rises with the render size and the shadowed lights.',
  ),
  'pass.pagedShadow projection disks': word(
    'paged shadow map sun penumbra',
    "Reads the part of the sun's disk hidden from each pixel, where its shadow is soft and it traces no ray; rises with the penumbras on screen.",
  ),
  'pass.pagedShadow projection hair': word(
    'paged shadow map hair projection',
    'Projects the shadow pages onto the hair strands; rises with the strands on screen.',
  ),
  'pass.pagedShadow projection perLight clear': word(
    'paged shadow map per-light mask clear',
    'Clears the per-light shadow masks before they are projected; rises with the render size and the lights.',
  ),
  'pass.pagedShadow projection perLight project': word(
    'paged shadow map per-light projection',
    "Projects each light's shadow pages into its own mask; rises with the render size and the shadowed lights.",
  ),
  'pass.pagedShadow accumulateStats': word(
    'paged shadow map page statistics',
    'Adds up the shadow pages requested, allocated and cached for the instruments; a small fixed cost.',
  ),
  'pass.pagedShadow visualize': word(
    'paged shadow map page view',
    "Draws the paged shadow maps' debug view of the pages; only while that view is shown.",
  ),
  'pass.pagedShadow render cull': word(
    'paged shadow map cull',
    'Culls the casters against the marked pages before they are drawn into them; rises with the casters and the pages.',
  ),
  'pass.pagedShadow render raster': word(
    'paged shadow map raster',
    'Draws the casters into the marked shadow pages with the hardware raster; rises with the triangles drawn.',
  ),
  'pass.pagedShadow render software': word(
    'paged shadow map software raster',
    'Draws the small triangles of the casters into the pages with the compute raster; rises with the small triangles.',
  ),
  'pass.pagedShadow render cullSecond': word(
    'paged shadow map second cull',
    'Culls again the casters the first pass left out, tested against the occlusion pyramid; rises with the casters.',
  ),
  'pass.pagedShadow render rasterSecond': word(
    'paged shadow map second raster',
    'Draws the casters the second cull kept, with the hardware raster; rises with their triangles.',
  ),
  'pass.pagedShadow render softwareSecond': word(
    'paged shadow map second software raster',
    'Draws the small triangles the second cull kept, with the compute raster; rises with them.',
  ),
  'pass.pagedShadow render atlas clear': word(
    'shadow atlas clear',
    "Clears the classic shadow atlas's layers before the casters are drawn into them; rises with the atlas size.",
  ),
  'pass.pagedShadow render atlas raster': word(
    'shadow atlas raster',
    'Draws the casters into the classic shadow atlas, a layer at a time; rises with the triangles drawn.',
  ),
  'pass.pagedShadow render atlas raster sort': word(
    'shadow atlas sort',
    "Sorts the casters' draws by atlas tile before the atlas is drawn; rises with the draws.",
  ),
  'pass.pagedShadow render atlas raster out': word(
    'shadow atlas copy',
    "Copies the classic shadow atlas's tiles into the page pool, after the raster or once after the last; rises with the tiles.",
  ),
  'pass.pagedShadow render atlas rasterSecond': word(
    'shadow atlas second raster',
    "Draws into the classic shadow atlas the casters the occlusion's second cull kept; rises with their triangles.",
  ),
  'pass.pagedShadow render atlas rasterSecond sort': word(
    'shadow atlas second sort',
    "Sorts the second cull's draws by atlas tile before they are drawn; rises with the draws.",
  ),
  'pass.pagedShadow render atlas rasterSecond out': word(
    'shadow atlas second copy',
    "Copies the classic shadow atlas's tiles into the page pool after the second raster; rises with the tiles.",
  ),
  'pass.pagedShadow denoise': word(
    'paged shadow map denoise',
    "Filters the shadow masks' noise, guided by the depth and the normals; rises with the render size and the soft shadows.",
  ),
  'pass.pagedShadow denoise tiles': word(
    'paged shadow map denoise tiles',
    'Finds the tiles of the image where the shadows are soft, the only ones the denoise filters and the sun penumbra pass reads; rises with the penumbras on screen.',
  ),
  'pass.pagedShadow firstPersonSelfShadow': word(
    'first-person self shadow',
    "Traces the first-person body's shadow on itself; only with a first-person view.",
  ),
  'pass.pagedShadow firstPersonSelfShadow merge': word(
    'first-person shadow merge',
    "Merges the first-person self shadow into the local lights' masks; only with a first-person view.",
  ),
  'pass.pagedShadow rayTracedShadow': word(
    'ray-traced shadows',
    'Traces the shadows of the lights asked to be ray traced against the distance fields; rises with the render size and those lights.',
  ),
  'pass.pagedShadow rayTracedShadow merge': word(
    'ray-traced shadow merge',
    "Merges the ray-traced shadows into the local lights' masks; rises with the render size.",
  ),
  'pass.pagedShadow descent flags growth': word(
    'paged shadow map descent flags growth',
    "Copies the shadow descent's flag table into a larger one when the casters outgrow it; once a growth.",
  ),
  'pass.pagedShadow growTables': word(
    'paged shadow map tables growth',
    "Copies the previous frame's shadow tables into larger ones when the lights or the pages outgrow them; once a growth.",
  ),
  'pass.pagedShadow throttle carry': word(
    'paged shadow map throttle carry',
    "Copies the shadow throttle's feedback and history into its grown buffers, so the pages keep their history; once a growth.",
  ),
  'pass.hair strands bounds and tangents': word(
    'hair bounds and tangents',
    "Computes the strands' tangents and the bounds of their groups; rises with the strands.",
  ),
  'pass.hair strands voxelization': word(
    'hair voxelization',
    "Writes the strands' density into the voxel volume the lighting and the shadows read; rises with the strands and the volume.",
  ),
  'pass.hair strands scattering table': word(
    'hair scattering table',
    "Builds the table of how light scatters in a hair fibre; once, when the hair's settings change.",
  ),
  'pass.hair strands visibility': word(
    'hair visibility',
    "Rasters the strands' visibility samples and compacts them per pixel; rises with the strands on screen.",
  ),
  'pass.hair strands visibility draw': word(
    'hair visibility draw',
    'Draws the strands into the multisampled visibility target; rises with the strands on screen.',
  ),
  'pass.hair strands visibility resolve': word(
    'hair visibility resolve',
    "Resolves the multisampled visibility into the strands' samples per pixel; rises with the render size.",
  ),
  'pass.hair strands depth under full coverage': word(
    'hair full-coverage depth',
    'Writes the depth of the pixels the strands cover wholly, so the surfaces behind are not shaded; rises with the strands on screen.',
  ),
  'pass.hair strands coverage count': word(
    'hair coverage count',
    'Counts the strands covering each pixel; rises with the strands on screen.',
  ),
  'pass.hair strands coverage mapping': word(
    'hair coverage mapping',
    'Turns the counts into the coverage the composition blends with; rises with the render size.',
  ),
  'pass.hair strands forward visibility': word(
    'hair forward visibility',
    'Bins and rasters the strands of the forward path into its depth grid; rises with the strands on screen.',
  ),
  'pass.hair strands forward colour raster': word(
    'hair forward colour',
    "Rasters the forward path's strands with their lit colours; rises with the strands on screen.",
  ),
  'pass.hair strands curve raster clear output': word(
    'hair curve raster clear',
    "Clears the curve raster's output before the strands are drawn; rises with the render size.",
  ),
  'pass.hair strands curve raster pipeline': word(
    'hair curve raster',
    'Rasters the strands as curves in tiles; rises with the strands on screen.',
  ),
  'pass.hair strands curve raster compose': word(
    'hair curve compose',
    "Lays the curve raster's output onto the image; rises with the render size.",
  ),
  'pass.hair strands transmittance': word(
    'hair transmittance',
    'Draws how much light passes through the strands towards each light; rises with the strands and the lights.',
  ),
  'pass.hair strands transmittance resolve': word(
    'hair transmittance resolve',
    'Resolves the multisampled transmittance per pixel; rises with the render size.',
  ),
  'pass.hair strands deep shadow allocate': word(
    'hair deep shadow allocate',
    "Gives each light's deep shadow map its place in the atlas; rises with the shadowed lights.",
  ),
  'pass.hair strands deep shadow front depth': word(
    'hair deep shadow front',
    "Draws the nearest strand depth of each light's deep shadow map; rises with the strands and the lights.",
  ),
  'pass.hair strands deep shadow layers': word(
    'hair deep shadow layers',
    "Draws the strands' density in layers behind that front; rises with the strands and the lights.",
  ),
  'pass.hair strands light': word(
    'hair lighting',
    "Lights the strands' samples with the scene's lights; rises with the strands on screen and the lights.",
  ),
  'pass.hair strands light transmittance': word(
    'hair light transmittance',
    "Reads each light's transmittance through the strands into their lighting; rises with the strands and the lights.",
  ),
  'pass.hair strands sampled lights': word(
    'hair sampled lights',
    'Lights the strands with the lights the many-light sampling picks; rises with the strands on screen.',
  ),
  'pass.hair strands static light': word(
    'hair static light',
    'Gathers the static lighting of the strands from the light maps and volumes; rises with the strands.',
  ),
  'pass.hair strands environment sh sky': word(
    'hair sky (harmonics)',
    'Lights the strands with the sky through its spherical harmonics; rises with the strands.',
  ),
  'pass.hair strands environment adhoc sky': word(
    'hair sky (approximate)',
    'Lights the strands with the sky through the approximate integration; rises with the strands.',
  ),
  'pass.hair strands environment uniform sky': word(
    'hair sky (sampled)',
    'Lights the strands with the sky by sampling it uniformly through the voxels; rises with the strands.',
  ),
  'pass.hair strands sky occlusion': word(
    'hair sky occlusion',
    'Darkens the sky light of the surfaces under the strands; rises with the render size.',
  ),
  'pass.hair strands shadow on the surfaces': word(
    'hair shadow on surfaces',
    "Casts the strands' shadow onto the surfaces; rises with the render size and the shadowed lights.",
  ),
  'pass.hair strands g buffer override': word(
    'hair surface override',
    "Writes the strands into the surfaces' buffers so the lighting treats them as surfaces; rises with the strands on screen.",
  ),
  'pass.hair strands g buffer override depth': word(
    'hair surface override depth',
    "Writes the depth of the strands written into the surfaces' buffers; rises with the strands on screen.",
  ),
  'pass.hair strands composition': word(
    'hair composition',
    'Lays the lit strands onto the image with their coverage; rises with the render size.',
  ),
  'pass.hair strands marked depth': word(
    'hair marked depth',
    'Writes the strands into the marked depth the outline and the post materials read; only where asked.',
  ),
  'pass.hair strands debug lines': word(
    'hair debug lines',
    "Draws the lines of the hair's debug view; only while it is shown.",
  ),
  'pass.hair strands debug lines frusta': word(
    'hair debug frusta',
    "Writes the lines of the light frusta of the hair's debug view; only while it is shown.",
  ),
  'pass.hair strands debug lines macro': word(
    'hair debug groups',
    "Writes the lines of the strands' group boxes of the hair's debug view; only while it is shown.",
  ),
  'pass.hair strands debug lines nodes': word(
    'hair debug nodes',
    "Writes the lines of the strands' tree nodes of the hair's debug view; only while it is shown.",
  ),
  'pass.hair strands debug panels atlas': word(
    'hair debug atlas',
    "Draws the hair's debug panel of the deep shadow atlas; only while it is shown.",
  ),
  'pass.hair strands debug panels voxels': word(
    'hair debug voxels',
    "Draws the hair's debug panel of the voxel volume; only while it is shown.",
  ),
  'pass.sun field shadow cull': word(
    'sun field shadow cull',
    "Culls the meshes' distance fields against the sun's shadow tiles; rises with the meshes.",
  ),
  'pass.sun field shadow offsets': word(
    'sun field shadow offsets',
    "Lays out each tile's list of the meshes that shadow it; rises with the tiles.",
  ),
  'pass.sun field shadow count tiles': word(
    'sun field shadow tile count',
    'Counts the meshes each shadow tile holds; rises with the meshes.',
  ),
  'pass.sun field shadow write tiles': word(
    'sun field shadow tile write',
    "Writes the meshes into each shadow tile's list; rises with the meshes.",
  ),
  'pass.field sky occlusion grid': word(
    'field occlusion grid',
    'Builds the grid of the meshes the field-sky occlusion traces; rises with the meshes.',
  ),
  'pass.field sky occlusion cull': word(
    'field occlusion cull',
    "Culls the meshes' distance fields against the screen tiles; rises with the meshes.",
  ),
  'pass.field sky occlusion offsets': word(
    'field occlusion offsets',
    "Lays out each screen tile's list of meshes; rises with the tiles.",
  ),
  'pass.field sky occlusion count tiles': word(
    'field occlusion tile count',
    'Counts the meshes each screen tile holds; rises with the meshes.',
  ),
  'pass.field sky occlusion write tiles': word(
    'field occlusion tile write',
    "Writes the meshes into each screen tile's list; rises with the meshes.",
  ),
  'pass.field sky occlusion cones': word(
    'field occlusion cones',
    'Traces the occlusion cones through the distance fields; rises with the render size.',
  ),
  'pass.field sky occlusion history': word(
    'field occlusion history',
    "Blends the occlusion with the last images'; rises with the render size.",
  ),
  'pass.field sky occlusion pack': word(
    'field occlusion pack',
    'Packs the occlusion for the lighting to read; rises with the render size.',
  ),
  'pass.world field reset': word(
    'global field reset',
    "Clears the world field's pages before it is rebuilt; when the field is reset.",
  ),
  'pass.world field update, static': word(
    'global field update (static)',
    "Rebuilds the world field's pages the still meshes changed; rises with the pages updated.",
  ),
  'pass.world field update, movable': word(
    'global field update (movable)',
    "Rebuilds the world field's pages the moving meshes touch; rises with them.",
  ),
  'pass.world field page statistics': word(
    'global field statistics',
    "Counts the world field's pages for its debug view; only while it is shown.",
  ),
  'pass.mesh field streaming': word(
    'mesh field streaming',
    "Brings the meshes' distance fields in and out of the atlas; rises with the fields streamed.",
  ),
  'pass.mesh field atlas growth': word(
    'mesh field atlas growth',
    "Copies the meshes' distance field bricks into a larger atlas when they outgrow it; once a growth.",
  ),
  'pass.sky light face': word(
    'sky light capture face',
    "Draws one face of the sky light's cube capture; rises with the capture's size.",
  ),
  'pass.sky light clouds': word(
    'sky light clouds',
    "Traces the clouds into the sky light's capture; rises with the capture's size.",
  ),
  'pass.sky light sky table': word(
    'sky light sky table',
    "Builds the sky table the sky light's capture reads; rises with the table's size.",
  ),
  'pass.sky light copy': word(
    'sky light copy',
    "Copies the captured cube for its filtering; rises with the capture's size.",
  ),
  'pass.sky light mips': word(
    'sky light mips',
    'Builds the smaller levels of the captured cube; rises with its size.',
  ),
  'pass.sky light filter': word(
    'sky light filter',
    'Filters the captured cube for the rough reflections; rises with its size.',
  ),
  'pass.sky light harmonics': word(
    'sky light harmonics',
    'Sums the captured cube into spherical harmonics for the diffuse sky light; a small fixed cost.',
  ),
  'pass.sky light table': word(
    'traced sky light table',
    "Builds the sky table the traced sky light reads; rises with the table's size.",
  ),
  'pass.sky light directions': word(
    'traced sky light directions',
    'Chooses the directions the traced sky light samples; rises with the render size.',
  ),
  'pass.sky light trace': word(
    'traced sky light',
    "Traces the sky light's occlusion through the scene; rises with the render size.",
  ),
  'pass.sky light composite': word(
    'traced sky light composite',
    'Lays the traced sky light onto the image; rises with the render size.',
  ),
  'pass.sky light scene': word(
    'sky light scene capture',
    "Filters the captured sky light: its mips, its harmonics and its filter, in one submit; rises with the capture's size.",
  ),
  'pass.sky meshes face': word(
    'sky meshes face',
    "Draws the sky meshes into a face of the sky's capture; rises with the sky meshes.",
  ),
  'pass.sky meshes copy': word(
    'sky meshes copy',
    "Copies the sky meshes' capture for the sky to read; rises with its size.",
  ),
  'pass.cloud global mask': word(
    'cloud global mask',
    "Generates the clouds' coverage mask and its mips, once; costs only the image that makes it.",
  ),
  'pass.cloud height profile': word(
    'cloud height profile',
    "Generates the clouds' height profile and its mips, once; costs only the image that makes it.",
  ),
  'pass.cloud depth range': word(
    'cloud depth range',
    'Finds the depth range the clouds are traced over; rises with the render size.',
  ),
  'pass.cloud empty space': word(
    'cloud empty space',
    'Finds the empty space the cloud trace can skip; rises with the render size.',
  ),
  'pass.cloud trace': word(
    'cloud trace',
    "Marches the rays through the cloud layer; rises with the render size and the clouds' quality.",
  ),
  'pass.cloud haze': word(
    'cloud haze',
    'Traces the haze in and under the clouds; rises with the render size.',
  ),
  'pass.cloud reconstruction': word(
    'cloud reconstruction',
    'Rebuilds the full clouds from the traced pixels and the last images; rises with the render size.',
  ),
  'pass.cloud composition': word(
    'cloud composition',
    'Lays the clouds onto the image; rises with the render size.',
  ),
  'pass.cloud composition behind water': word(
    'clouds behind water',
    'Lays the clouds onto the image seen through the water; rises with the water on screen.',
  ),
  'pass.cloud holdout': word(
    'cloud holdout',
    "Cuts the clouds out where the image's alpha is held out; rises with the render size.",
  ),
  'pass.cloud shadow': word(
    'cloud shadow',
    "Traces the clouds' shadow map for the sun; rises with the map's size.",
  ),
  'pass.cloud sky occlusion': word(
    'cloud sky occlusion',
    "Traces how much of the sky the clouds hide, for the sky light; rises with the map's size.",
  ),
  'pass.cloud lightning volume': word(
    'cloud lightning volume',
    'Builds the volume the lightning lights the clouds with; when the clouds change.',
  ),
  'pass.cloud layout pattern': word(
    'cloud layout pattern',
    "Builds the pattern the clouds' layout reads; when the clouds change.",
  ),
  'pass.fog local volumes cull': word(
    'fog volumes cull',
    'Culls the fog spheres against the froxel tiles; rises with the volumes.',
  ),
  'pass.fog local volumes sky': word(
    'fog volumes sky',
    'Lights the fog spheres with the sky; rises with the volumes.',
  ),
  'pass.path tracer light grid': word(
    'path tracer light grid',
    'Builds the grid of the lights the path tracer samples; when the lights change.',
  ),
  'pass.path tracer air optical depth': word(
    'path tracer air depth',
    "Builds the air's optical depth table the path tracer reads; when the atmosphere changes.",
  ),
  'pass.path tracer cloud acceleration map': word(
    'path tracer cloud map',
    'Builds the map the path tracer skips the empty clouds with; when the clouds change.',
  ),
  'pass.path tracer sky table': word(
    'path tracer sky table',
    'Builds the sky table the path tracer samples; when the sky changes.',
  ),
  'pass.path tracer sample': word(
    'path tracer sample',
    "Traces the path tracer's samples for the image; rises with the render size and the bounces.",
  ),
  'pass.path tracer error mips': word(
    'path tracer error mips',
    "Builds the levels of the samples' error the adaptive sampling reads; rises with the render size.",
  ),
  'pass.path tracer normal space': word(
    'path tracer normal space',
    'Writes the normals and depth the denoiser is guided by; rises with the render size.',
  ),
  'pass.path tracer denoiser': word(
    'path tracer denoiser',
    'Denoises the path-traced image; rises with the render size.',
  ),
  'pass.path tracer denoiser motion view': word(
    'path tracer motion view',
    "Draws the denoiser's motion debug view; only while it is shown.",
  ),
  'pass.path tracer denoiser warp view': word(
    'path tracer warp view',
    "Draws the denoiser's warp debug view; only while it is shown.",
  ),
  'pass.path tracer display': word(
    'path tracer display',
    'Shows the path-traced image on the screen; rises with the render size.',
  ),
  'pass.imprint capture clear': word(
    'imprint capture clear',
    'Clears the surface atlas imprints about to be captured; rises with the imprints captured.',
  ),
  'pass.imprint capture cull': word(
    'imprint capture cull',
    'Culls the meshes against the imprints about to be captured; rises with the imprints and the meshes.',
  ),
  'pass.imprint capture raster': word(
    'imprint capture raster',
    "Draws the meshes into the imprints' captures; rises with the triangles captured.",
  ),
  'pass.imprint capture export': word(
    'imprint capture export',
    "Writes the captured imprints into the surface atlas's atlas; rises with the imprints captured.",
  ),
  'pass.imprint capture flags growth': word(
    'imprint capture flags growth',
    "Copies the imprint captures' flag table into a larger one when the captures outgrow it; once a growth.",
  ),
  'pass.surface atlas clear depth': word(
    'surface atlas clear depth',
    "Clears the surface atlas's depth layer to a texel with no surface; when the atlas is made or reset.",
  ),
  'pass.surface atlas clear albedo': word(
    'surface atlas clear albedo',
    "Clears the surface atlas's albedo layer; when the atlas is made or reset.",
  ),
  'pass.surface atlas clear normal': word(
    'surface atlas clear normal',
    "Clears the surface atlas's normal layer; when the atlas is made or reset.",
  ),
  'pass.surface atlas clear emissive': word(
    'surface atlas clear emission',
    "Clears the surface atlas's emission layer; when the atlas is made or reset.",
  ),
  'pass.surface atlas clear direct': word(
    'surface atlas clear direct light',
    "Clears the surface atlas's direct lighting layer; when the atlas is made or reset, or its direct light goes stale.",
  ),
  'pass.surface atlas clear indirect': word(
    'surface atlas clear indirect light',
    "Clears the surface atlas's indirect lighting layer; when the atlas is made or reset.",
  ),
  'pass.surface atlas clear final': word(
    'surface atlas clear final light',
    "Clears the surface atlas's final lighting layer; when the atlas is made or reset.",
  ),
  'pass.surface atlas clear frames': word(
    'surface atlas clear radiosity frames',
    "Clears the surface atlas's radiosity frames layer; when the atlas is made or reset.",
  ),
  'pass.surface atlas feedback table arguments': word(
    'surface atlas feedback arguments',
    "Prepares the dispatch of the surface atlas's feedback table; a small fixed cost.",
  ),
  'pass.surface atlas feedback table': word(
    'surface atlas feedback table',
    'Builds the table of the imprints the image asked for; rises with the imprints seen.',
  ),
  'pass.surface atlas feedback compaction': word(
    'surface atlas feedback compaction',
    'Compacts the imprints the image asked for into a list; rises with the imprints seen.',
  ),
  'pass.surface atlas view': word(
    'surface atlas view',
    "Draws the surface atlas's atlas debug view; only while it is shown.",
  ),
  'pass.inspection reflections': word(
    'inspection reflections',
    'Traces the reflection rays the inspection draws; only while it is shown.',
  ),

  'control.resolution': word(
    'Resolution',
    "The share of the display, per axis, the image is drawn at (`world.quality.resolution`); temporal antialiasing rebuilds it to the display. Auto is the engine's own: the share the display's size calls for, fixed.",
  ),
  'control.quality': word(
    'Quality',
    'The level of every quality group at once (`world.quality.preset`); Auto takes the levels the benchmark kept for this machine.',
  ),
  // The engine's own resolution, `STANDARD_RESOLUTION` (`runtime/qualityNames.ts`).
  'control.resolutionAuto': word(
    'Auto',
    "The engine's own resolution: the share of the display its size calls for, fixed, the one a page that asks no scale draws at.",
  ),
  'control.qualityAuto': word(
    'Auto',
    'Each group at the level the hardware benchmark kept for this machine; with none kept, the benchmark runs once beside the drawing (3 s at most) and Balanced draws until it answers.',
  ),
  'control.custom': word(
    'Custom',
    'The page asks beyond these choices: a resolution scale or a dynamic mode of its own, which a choice here replaces; or groups at levels of their own (`world.quality.set`), which a preset chosen here leaves at their level.',
  ),
  'control.customOver': word(
    'Custom · {preset}',
    'The preset {preset} chosen here, and groups the page set to levels of their own (`world.quality.set`), which a preset leaves at their level.',
  ),
  'control.resolutionChoice': word(
    '{name} {pct} %',
    'A resolution mode, then the share of the display it asks per axis.',
  ),
  'resolution.native': word(
    'Native',
    "The display's own resolution: one drawn pixel per displayed pixel.",
  ),
  'resolution.sharp': word(
    'Sharp',
    '{pct} % of the display per axis, one drawn pixel per {ratio} displayed, rebuilt by the temporal upscale: close to the native image.',
  ),
  'resolution.mixed': word(
    'Mixed',
    '{pct} % of the display per axis, one drawn pixel per {ratio} displayed, rebuilt by the temporal upscale: sharpness and speed balanced.',
  ),
  'resolution.fast': word(
    'Fast',
    '{pct} % of the display per axis, one drawn pixel per {ratio} displayed, rebuilt by the temporal upscale: a quarter of the pixels.',
  ),
  'resolution.turbo': word(
    'Turbo',
    '{pct} % of the display per axis, one drawn pixel per {ratio} displayed, rebuilt by the temporal upscale: the fastest.',
  ),
  'quality.smooth': word('Smooth', 'The lightest levels: the frame rate first.'),
  'quality.balanced': word('Balanced', 'Levels between the frame rate and the detail.'),
  'quality.fine': word('Fine', 'Fine levels: more detail for more time.'),
  'quality.max': word('Max', 'The highest real-time levels.'),
  'quality.cinematic': word('Cinematic', 'Levels beyond real time, for stills and captures.'),
  'control.details': word(
    'Details',
    'Opens the details window over the view: the frame as a diagram, every stage and pass, why each image was drawn, the last minutes, memory and scene. While it is open the GPU is timed on every image unless you chose another sampling; closed, it costs nothing.',
  ),
  'details.label': word(
    'Engine details',
    'Everything the instruments read of the engine, tab by tab; Esc or × closes it.',
  ),
  'details.close': word('Close', 'Closes the details window (Esc).'),
  'tab.overview': word(
    'Overview',
    'The frame as a diagram: each GPU stage a bar as long as its time, the CPU under it, the refresh budget a line; what holds the frame said in words. Click a stage to open its rows.',
  ),
  'tab.history': word(
    'History',
    "The last five minutes, one point a second: the image's, the GPU's and the CPU's time, the seconds that stuttered and the ones whose images named a cause.",
  ),
  'stageGroup.scene': word('World', 'What moves the world: physics, animations, lights.'),
  'stageGroup.cut': word(
    'Cut and streaming',
    'What the engine chooses to draw and brings to the GPU: the cut, the pages, the uploads, the textures.',
  ),
  'stageGroup.commands': word('Commands', 'Recording and sending the GPU commands.'),
  'stageGroup.surfaces': word(
    'Surfaces',
    'Drawing the surfaces: the depth pyramid, the geometry, the decals and the transparents.',
  ),
  'stageGroup.light': word(
    'Light',
    'Lighting the surfaces: the surface atlas, the shadows, the light lists, the bounce, the reflections and the lighting.',
  ),
  'stageGroup.image': word('Image', 'Finishing the image: antialiasing, effects and the present.'),
  'stageGroup.apart': word(
    'Apart',
    'GPU work outside the image, the instruments’ own, and passes no stage declares.',
  ),
  'overview.said': word(
    'The image takes {frame} ms, the GPU {gpu} ms, the CPU {cpu} ms; {wait} ms beyond the busier processor, on a {budget} ms refresh.',
    "The frame in one sentence while nothing tells what holds it yet: the processors' times and the interval beyond the busier one, which holds the wait for the display and any device work between images.",
  ),
  'overview.said.gpu': word(
    'Limited by the GPU — the image takes {frame} ms, the GPU {gpu} ms, the CPU {cpu} ms; {wait} ms beyond the busier processor, on a {budget} ms refresh.',
    "The frame in one sentence: the GPU's time set how many refreshes an image stays on screen; then the processors' times and the interval beyond the busier one.",
  ),
  'overview.said.cpu': word(
    'Limited by the CPU — the image takes {frame} ms, the GPU {gpu} ms, the CPU {cpu} ms; {wait} ms beyond the busier processor, on a {budget} ms refresh.',
    "The frame in one sentence: the main thread's time set how many refreshes an image stays on screen; then the processors' times and the interval beyond the busier one.",
  ),
  'overview.said.pacing': word(
    "Limited by the display's pacing — the image takes {frame} ms, the GPU {gpu} ms, the CPU {cpu} ms; {wait} ms beyond the busier processor, on a {budget} ms refresh.",
    "The frame in one sentence: neither processor set how many refreshes an image stays on screen, the display's refresh, the page or a frame cap did; then the processors' times and the interval beyond the busier one.",
  ),
  'overview.unread': word(
    'No time read yet',
    'The GPU and CPU stages appear once the frame time reader has read a second.',
  ),
  'overview.stage': word(
    '{name}: {ms} ms · {share} % of the image',
    "A stage of the frame, its mean time over the last second and its share of the GPU's image; click to open its rows.",
  ),
  'table.name': word(
    'Name',
    'The stage, and its passes under it; click to sort in the pipeline order.',
  ),
  'table.avg': word(
    'Avg',
    'Mean over the last second; coloured against the refresh budget: orange past a quarter, red past a half. Click to sort.',
  ),
  'table.p95': word(
    'p95',
    'The 95th percentile over the last second: 1 image in 20 takes longer. Click to sort.',
  ),
  'table.max': word('Max', 'The longest over the last second. Click to sort.'),
  'table.share': word(
    '% of image',
    "Share of the GPU's image (or the CPU's frame). Click to sort.",
  ),
  'table.trend': word('Last minute', 'The mean of each second over the last minute.'),
  'history.stutter': word(
    'stutter',
    'A second with at least one image the display had to wait for longer than its usual cadence: a red mark at the top.',
  ),
  'history.cause': word(
    'cause',
    'A second whose images named what moved them: a yellow mark at the foot; point at it to read the causes.',
  ),
  'history.point': word(
    '{ago} s ago · image {frame} ms (max {max}) · GPU {gpu} ms · CPU {cpu} ms',
    'The second under the pointer: its mean times and its longest image.',
  ),
  'history.unread': word(
    'Nothing read yet',
    'One point a second from what the frame time reader reads, whatever the panel shows: the first comes after a second.',
  ),
  'history.zoom': word(
    'from {from} s to {to} s ago · double-click: the last five minutes',
    'Drag across the chart to zoom on a span; double-click to see the last five minutes again.',
  ),
  'history.clipped': word(
    '▲ past the scale',
    "A small triangle at the chart's top edge, in a line's colour: that second's time passed the scale's top, a spike the scale leaves out; point at it to read it whole.",
  ),

  'pass.material bins': word(
    'material bins',
    'Sorts the pixels into one bin per material class before each class shades its own; rises with the render size.',
  ),
  'pass.material shading': word(
    'material shading',
    "One material class shading its bin's pixels, each decoding its own triangle; rises with the pixels of that class.",
  ),
  'pass.blend responsiveness': word(
    'blend responsiveness',
    'Marks where the transparents ask the temporal filter to follow them faster; rises with the transparent pixels.',
  ),
  'pass.blend layers motion': word(
    'blend layers motion',
    'Draws the motion each transparent layer moved by, which the temporal filter lets a pixel’s history follow; rises with the transparent pixels.',
  ),
  'pass.alpha holdout start': word(
    'alpha holdout start',
    "Starts the holdout target from the lit image's alpha; rises with the render size.",
  ),
  'pass.blend alpha holdout': word(
    'blend alpha holdout',
    'Draws the holdout layers into their target; rises with their pixels.',
  ),
  'pass.alpha holdout apply': word(
    'alpha holdout apply',
    "Lays the holdout's visibility back over the lit image's alpha; rises with the render size.",
  ),
  'pass.translucent radiance mark': word(
    'translucent radiance mark',
    'Marks the probe cache cells the translucent surfaces read; rises with the translucent pixels.',
  ),
  'pass.sorted translucency collect': word(
    'sorted translucency collect',
    'Collects the translucent layers of each pixel for their sort; rises with the layers per pixel.',
  ),
  'pass.sorted translucency combine': word(
    'sorted translucency combine',
    'Composes the sorted layers front to back onto the translucency target; rises with the layers per pixel.',
  ),
  'pass.water': word('water', 'Shades the thin water; rises with the water pixels on screen.'),
  'pass.water scene copy': word(
    'water scene copy',
    'Copies the scene without the water for its refraction; rises with the render size.',
  ),
  'pass.water depth': word('water depth', "Draws the water's depth; rises with its pixels."),
  'pass.water refraction mask': word(
    'water refraction mask',
    'Masks what the water may refract; rises with its pixels.',
  ),
  'pass.water tiles': word(
    'water tiles',
    'Lists the screen tiles that hold water; rises with the render size.',
  ),
  'pass.water velocity': word(
    'water velocity',
    "Writes the water surface's motion for the temporal filter; rises with its pixels.",
  ),
  'pass.water sun shadow': word(
    'water sun shadow',
    'Shadows the water from the sun; rises with its pixels.',
  ),
  'pass.water caustics': word(
    'water caustics',
    "Gathers the sun's light the waves bend under the water; the same for any render size.",
  ),
  'pass.water caustics reach': word(
    'water caustics reach',
    'Finds the depths of floor in view under the water; rises with the water on screen.',
  ),
  'pass.water caustics levels': word(
    'water caustics levels',
    'Makes the levels of detail of the light under the water; the same for any render size.',
  ),
  'pass.water ripples': word(
    'water ripples',
    "Makes the images of the water's fine ripples, once a session.",
  ),
  'pass.water composite': word(
    'water composite',
    "Composes the water's reflection and refraction over the image; rises with its pixels.",
  ),
  'pass.hzb occlusion roots': word(
    'hzb occlusion roots',
    "Derives the root boxes' corners for their test against the depth pyramid; rises with the roots.",
  ),
  'pass.hardware occlusion boxes': word(
    'hardware occlusion boxes',
    'Draws the root boxes against the depth, one occlusion query a group; rises with the boxes tested.',
  ),
  'pass.hardware occlusion small depth': word(
    'hardware occlusion small depth',
    'Builds the small depth the occlusion boxes are drawn against; rises with the render size.',
  ),
  'pass.hardware occlusion verdicts': word(
    'hardware occlusion verdicts',
    "Turns the queries' counts into visible or hidden verdicts; rises with the boxes tested.",
  ),
  'pass.surface atlas': word(
    'surface atlas',
    'Updates the surface atlas: its imprints captured, cleared, fed back and shown; rises with the imprints to update.',
  ),
  'pass.surface atlas lighting': word(
    'surface atlas lighting',
    "Lights the surface atlas's imprints the bounce reads; rises with the imprints and the lights.",
  ),
  'pass.imprint capture': word(
    'imprint capture',
    'Captures the imprints of the surface atlas from the meshes; rises with the imprints captured this image.',
  ),
  'pass.view probes': word(
    'view probes',
    'Places probes on the image, traces, filters and blends them for the bounced light; rises with the render size and the rays.',
  ),
  'pass.reflection hit shading': word(
    'reflection hit shading',
    "Lights again the reflection rays' hits, sorted by material; rises with the rays that hit.",
  ),
  'pass.sky surfaces': word(
    'sky surfaces',
    'Draws the sky surfaces into the lit image ahead of the atmosphere, the fog and the clouds; rises with the sky pixels.',
  ),
  'pass.fog separate composition': word(
    'fog separate composition',
    'Lays the fog drawn in its own textures over the lit image; rises with the render size.',
  ),
  'pass.fog blur': word('fog blur', "Blurs the fog's own textures; rises with their size."),
  'pass.fog upsample': word(
    'fog upsample',
    "Brings the fog's textures back up to the image; rises with the render size.",
  ),
  'pass.fog temporal': word(
    'fog temporal',
    "Filters the fog's second level over time; rises with its size.",
  ),
  'pass.fog volume': word(
    'fog volume',
    "Builds the fog's volume: the depth of its cells, the light each scatters, the sum along each column; rises with the cells and the lights.",
  ),
  'pass.fog local volumes': word(
    'fog local volumes',
    'Draws the fog spheres; rises with the volumes on screen.',
  ),
  'pass.fog sun light pattern': word(
    'fog sun light pattern',
    "Draws the sun's light pattern for the volumetric fog; rises with its size.",
  ),
  'pass.light pattern atlas': word(
    'light pattern atlas',
    "Draws the lights' light patterns into their atlas; rises with the lights that have one.",
  ),
  'pass.toon profile bake': word(
    'toon profile bake',
    "Bakes a toon profile's images into the patterns the lights read; runs when a profile changes.",
  ),
  'pass.rect light atlas add': word(
    'rect light atlas add',
    "Draws a rectangle light's source picture into its atlas; runs when one is added.",
  ),
  'pass.rect light atlas copy': word(
    'rect light atlas copy',
    "Moves a rectangle light's slot to a new atlas; runs when the atlas grows.",
  ),
  'pass.rect light atlas filter': word(
    'rect light atlas filter',
    "Filters a level of the rectangle lights' atlas; runs when a picture changes.",
  ),
  'pass.rect light atlas clear': word(
    'rect light atlas clear',
    "Clears the rectangle lights' atlas; runs when it is made again.",
  ),
  'pass.rect light atlas debug': word(
    'rect light atlas debug',
    "Draws the rectangle lights' atlas for its debug view; only while that view is shown.",
  ),
  'pass.rect light atlas blit': word(
    'rect light atlas blit',
    "Lays the rectangle lights' atlas over the image for its debug view; only while that view is shown.",
  ),
  'pass.light profile atlas debug': word(
    'light profile atlas debug',
    "Draws the light profiles' atlas for its debug view; only while that view is shown.",
  ),
  'pass.light profile atlas blit': word(
    'light profile atlas blit',
    "Lays the light profiles' atlas over the image for its debug view; only while that view is shown.",
  ),
  'pass.light shapes': word(
    'light shapes',
    "Draws the lights' shapes as wireframes over the lit image; only while they are shown.",
  ),
  'pass.baked light volume light': word(
    'baked light volume light',
    "Gathers the baked light volume's light on the pixels before the indirect light reads it; rises with the render size.",
  ),
  'pass.baked light volume visualize': word(
    'baked light volume visualize',
    'Draws a sphere for each sample of the baked light volume; only while that view is shown.',
  ),
  'pass.translucent light volume': word(
    'translucent light volume',
    'Injects every light into the cells around the camera that the see-through surfaces are lit from; rises with the lights.',
  ),
  'pass.translucent light volume spheres': word(
    'translucent light volume spheres',
    'Draws a sphere for each cell of the translucent light volume; only while that view is shown.',
  ),
  'pass.translucency global illumination': word(
    'translucency global illumination',
    'Traces and filters the indirect light of the see-through surfaces into a grid fitted to the view; rises with its cells.',
  ),
  'pass.traced translucency trace': word(
    'traced translucency trace',
    'Traces rays through the see-through surfaces; rises with their pixels.',
  ),
  'pass.traced translucency denoise': word(
    'traced translucency denoise',
    "Denoises the see-through surfaces' traced rays; rises with their pixels.",
  ),
  'pass.traced translucency compose': word(
    'traced translucency compose',
    'Composes the traced see-through surfaces onto the lit image; rises with their pixels.',
  ),
  'pass.ambient occlusion': word(
    'ambient occlusion',
    'Finds how hidden each pixel is from its surroundings, at several resolutions; rises with the render size.',
  ),
  'pass.subsurface scattering': word(
    'subsurface scattering',
    'Spreads the light under the skin-like surfaces; rises with their pixels.',
  ),
  'pass.responsiveness clear': word(
    'responsiveness clear',
    'Clears the responsiveness the blends write and the temporal filter reads; rises with the render size.',
  ),
  'pass.velocity': word(
    'velocity',
    'Writes the motion of every pixel for the passes that read it; rises with the render size.',
  ),
  'pass.temporal measure flickering luma': word(
    'temporal measure flickering luma',
    'Measures where the brightness flickers from image to image; rises with the render size.',
  ),
  'pass.temporal measure thin geometry coverage': word(
    'temporal measure thin geometry coverage',
    'Measures how much of each pixel thin geometry covers; rises with the render size.',
  ),
  'pass.temporal thin geometry weight relaxation': word(
    'temporal thin geometry weight relaxation',
    "Relaxes the history's weight where thin geometry stands; rises with the render size.",
  ),
  'pass.tone table': word(
    'tone table',
    'Bakes the colour the display shows for every light into a small cube the composition reads; runs when the tone settings change.',
  ),
  'pass.motion blur': word(
    'motion blur',
    'Blurs along the motion of the pixels: its tiles, their spread and the filter; rises with the render size and the motion.',
  ),
  'pass.depth of field': word(
    'depth of field',
    'Blurs what is out of focus: its circles, tiles, gathers and sprites; rises with the render size and the blur.',
  ),
  'pass.post process material': word(
    'post process material',
    "Runs a post-process material over the whole image; rises with the render size and the material's work.",
  ),
  'pass.marked depth': word(
    'marked depth',
    'Writes the marked depth and stencil of the objects that ask for them; rises with those objects.',
  ),
  'pass.page install': word(
    'page install',
    'Installs geometry pages just loaded on the device; rises with the pages arriving.',
  ),
  'pass.ray query': word(
    'ray query',
    "Answers the page's picking rays on the GPU; rises with the rays asked.",
  ),
  'pass.ray query growth': word(
    'ray query growth',
    'Copies the page records into a larger buffer, or clears those added where the buffer still has room.',
  ),
  'pass.hair strands': word(
    'hair strands',
    'Any pass of the hair strands: their simulation, shadows, voxels and drawing; rises with the strands.',
  ),
  'pass.grass blades': word(
    'grass blades',
    'Any pass of the grass blades: their push field, their seeding, their raster into the surfaces and the depth pyramid sealed over them; rises with the blades on screen.',
  ),
  'pass.grass blades push field': word(
    'grass push field',
    "Steps the field about the eye that the walkers' steps bend the blades by, before the blades read it; rises with the pushers near the eye.",
  ),
  'pass.grass blades seed': word(
    'grass blade seeding',
    "Sows the blades the image sees: the ground's tiles, their cells and the raster's draw arguments; rises with the grass in view.",
  ),
  'pass.grass blades lay': word(
    'grass laid by steps',
    'Lays the fine grass down over the surfaces where a step bent it; nothing in a meadow no one walks.',
  ),
  'pass.grass blades draw': word(
    'grass blade raster',
    'Draws the blades into the surfaces and the depth, nearest first; rises with the blades on screen.',
  ),
  'pass.grass blades seal': word(
    'grass blade seal',
    'Builds the depth pyramid again over the depth the blades drew, so every pass after reads them as the surface they are; rises with the image size.',
  ),
  'pass.grass blades shadow': word(
    'grass blade shadows',
    "Casts the grass blades into the sun's shadow pages the image cleared; rises with the pages drawn again near the eye, at every image while the wind sways the blades, nothing once still pages are kept.",
  ),
  'pass.sun field shadow': word(
    'sun field shadow',
    "Traces the sun's far shadows through the distance fields; rises with the render size.",
  ),
  'pass.field sky occlusion': word(
    'field sky occlusion',
    'Traces the ambient occlusion through the distance fields; rises with the render size.',
  ),
  'pass.world field': word(
    'world field',
    'Builds the world field the traces read; rises with the meshes that move.',
  ),
  'pass.mesh field': word(
    'mesh field',
    "Builds a mesh's own distance field; runs when a mesh needs one.",
  ),
  'pass.mesh field trace cull': word(
    'mesh trace cull',
    "Lists the meshes whose distance fields the view's traces may reach; rises with the meshes in the scene.",
  ),
  'pass.mesh field trace scatter': word(
    'mesh trace scatter',
    'Puts each listed mesh into the grid cells of the view its field reaches; rises with the meshes listed and the cells they cover.',
  ),
  'pass.mesh field trace compact': word(
    'mesh trace compact',
    "Packs each grid cell's meshes into one list the traces read; rises with the meshes the cells hold.",
  ),
  'pass.path tracer': word(
    'path tracer',
    'Any pass of the path tracer: its samples, tables and display; rises with the samples a pixel.',
  ),
  'pass.air': word('air', "Builds the atmosphere's lookup tables; rises with the sun's moves."),
  'pass.sky': word(
    'sky',
    'Draws the sky over the image, captures the sky light and filters it; rises with the sky pixels and its captures.',
  ),
  'pass.opaque haze': word(
    'opaque haze',
    "Lays the atmosphere's haze over the opaque surfaces; rises with the render size.",
  ),
  'pass.cloud': word(
    'cloud',
    'Any pass of the volumetric clouds; rises with the cloud pixels and their steps.',
  ),
  'pass.light shafts': word(
    'light shafts',
    'Draws the light shafts of the sun; rises with the render size.',
  ),
  'pass.surface rewrite': word(
    'surface rewrite',
    'Rewrites the surfaces the sky and the fog change; rises with the render size.',
  ),
  'pass.debug lines appended': word(
    'debug lines appended',
    'Appends the lines of a debug view; only while that view is shown.',
  ),
  'pass.inspection reflection': word(
    'inspection reflection',
    "The inspection's reflection kernels; only while an inspection is open.",
  ),

  'reason.lost': word(
    'device lost',
    'The GPU device was lost: the image is drawn again once it is back.',
  ),
  'reason.capturing': word('capturing', 'A capture is under way: its images are drawn.'),
  'reason.capturePending': word('capture asked', 'A capture was asked and waits for its image.'),
  'reason.frameEncoder': word(
    'frame encoder',
    "The frame's commands are still being recorded: the image cannot be kept yet.",
  ),
  'reason.metricsPending': word(
    'metrics pending',
    "The last image's counts have not come back from the GPU yet.",
  ),
  'reason.cutMoving': word('cut moving', 'The cut of the geometry is still changing.'),
  'reason.overBudget': word(
    'over budget',
    'The cut wants more than its budget allows: it keeps refining.',
  ),
  'reason.noOccluderHistory': word(
    'no occluder history',
    'The occlusion test has no last image to test against yet.',
  ),
  'reason.deferredDrops': word(
    'drops deferred',
    'Geometry the cut let go is still waiting to be dropped.',
  ),
  'reason.bootstrap': word('starting', 'The view is in its first images.'),
  'reason.residencyBusy': word('pages loading', 'Geometry pages are still loading or installing.'),
  'reason.clustersOwed': word(
    'clusters owed',
    'Clusters the cut asked for have not been drawn yet.',
  ),
  'reason.texturesPending': word(
    'textures pending',
    'Texture tiles the view asked for are still loading.',
  ),
  'reason.shadowsPending': word(
    'shadows pending',
    'Shadow pages the view needs are not all drawn yet.',
  ),
  'reason.cutPending': word('cut pending', 'A new cut is asked and not yet adopted.'),
  'reason.coplanarPending': word(
    'coplanar layers pending',
    'Objects placed or moved in one plane with others are not all layered yet.',
  ),
  'reason.bounceProbes': word('bounce probes', "The bounced light's probes are still converging."),
  'reason.deforming': word('deforming', 'Geometry is being deformed this image.'),
  'reason.reflections': word('reflections', 'The reflections are still converging.'),
  'reason.hlodWarming': word('HLOD warming', 'HLOD levels are still being prepared.'),
  'reason.exposure': word('exposure', 'The automatic exposure is still adapting.'),
  'reason.finishing': word(
    'finishing',
    'The exposure’s or the finish’s settings, or the finish’s program, are not yet shown.',
  ),
  'reason.fogVolume': word('fog volume', "The fog's volume is still converging."),
  'reason.translucentLightVolume': word(
    'translucent light volume',
    'The translucent light volume is still converging.',
  ),
  'reason.translucentBounce': word(
    'translucent bounce',
    "The see-through surfaces' indirect light is still converging.",
  ),
  'reason.viewProbes': word('view probes', 'The view probes are still converging.'),
  'reason.screenIndirect': word(
    'screen indirect light',
    "The screen's indirect light is still forgetting the view's last change.",
  ),
  'reason.occlusion': word('occlusion', 'The occlusion verdicts are still settling.'),
  'reason.casterSettling': word(
    'shadow casters settling',
    'Shadow casters moved recently: their shadows are still settling.',
  ),
  'reason.noisePhase': word(
    'noise phase',
    'The image is one of the noise phases the temporal history needs to settle.',
  ),
  'reason.fieldsBuilding': word(
    'fields building',
    'A mesh made at run time still has its distance field built, a chunk an image.',
  ),
  'reason.notDrawn': word(
    'not drawn',
    "The view's last image asked was not drawn: the next frame draws it.",
  ),

  'term.taaConverging': word(
    'TAA converging',
    'The temporal antialiasing has not gathered its history yet: each image is drawn till it has.',
  ),
  'term.frameDifference': word(
    'frame difference',
    'The frame difference view draws every image to compare it with the one before.',
  ),
  'term.surfaceAtlas': word('surface atlas', 'The surface atlas is updating its imprints.'),
  'term.pathTracing': word('path tracing', 'The path tracer adds samples every image.'),
  'term.guides': word('guides', 'Animated guides are drawn over the image.'),
  'term.hairDebug': word('hair debug', 'A hair debug view is shown.'),
  'term.effects': word('effects', 'An effect changes over time.'),
  'term.postProcessMaterialsAnimated': word(
    'animated post-process',
    'A post-process material animates.',
  ),
  'term.particles': word('particles', 'Particles are alive.'),
  'term.lightPatterns': word('light patterns', 'A light pattern animates.'),
  'term.fogSunLightPattern': word(
    "fog's sun light pattern",
    "The sun's light pattern in the fog animates.",
  ),
  'term.waterRipples': word('water ripples', "The water's fine ripples slide."),
  'term.lightProfiles': word('light profiles', 'A light profile changes.'),
  'term.ambientCubemap': word('ambient cubemap', 'The ambient cubemap blends.'),
  'term.lightShapes': word('light shapes', "The lights' shapes are shown."),
  'term.graphsAnimated': word('animated materials', "A material's graph animates."),
  'term.blendGraphsAnimated': word(
    'animated transparents',
    "A transparent material's graph animates.",
  ),
  'term.fogVolumeAnimated': word('animated fog', 'A fog volume animates.'),
  'term.densityVolumesPlaying': word('playing volumes', 'A density volume plays.'),
  'term.decals': word('decals', 'A decal compiles, streams its textures or animates.'),
  'term.tyreMarks': word('tyre marks', "A tyre mark fades on the world's clock."),
  'term.grassBlades': word(
    'grass blades',
    "The wind or a push moves the grass's blades on the world's clock.",
  ),
  'term.clouds': word('clouds', 'The clouds move.'),
  'term.skyCubemaps': word('sky cubemaps', 'The sky cubemaps blend.'),
  'term.skyCaptureOwed': word(
    'sky capture owed',
    'The sky light captures the sky meshes that moved: the view draws until it shows them.',
  ),
  'term.finishAnimated': word('animated finish', 'The image finish (grain, vignette…) animates.'),
  'term.arrivalDither': word(
    'arrival dither',
    'A mesh that just arrived dithers in on the clock: the view draws until it is whole.',
  ),

  'answer.device refusal': word(
    'device refusal',
    'The device refused the work: the image waits until it is asked again.',
  ),
  'answer.targets in flight': word(
    'targets in flight',
    'The targets of the last image are still in use by the GPU.',
  ),
  'answer.lit program': word('lit program', "The lit image's program is still compiling."),
  'answer.sorted translucency buffers': word(
    'sorted translucency buffers',
    "The sorted translucency's buffers are still being made.",
  ),
  'answer.translucent object shadow table': word(
    'translucent shadow table',
    "The translucent objects' shadow table is still being made.",
  ),
  'answer.pipelines': word('pipelines', 'GPU pipelines are still compiling.'),
  'answer.targets refused': word(
    'targets refused',
    "The device refused the targets' size; it is asked again after a delay.",
  ),

  'because.firstImage': word('first image', "The view's first image."),
  'because.scene': word('scene changed', 'Something of the scene moved since the image kept.'),
  'because.view': word(
    'view changed',
    "The camera moved since the view's last image, or since the image kept a view setting changed or the engine redrew the view itself.",
  ),
  'because.resources': word(
    'resources changed',
    'A resource the image reads changed since the image kept.',
  ),
  'because.confirming': word(
    'confirming',
    'The image after a change, drawn once more to confirm it.',
  ),
  'because.unstable': word('unstable', "The last two images' work differed."),
  'because.noiseClock': word('noise clock', "The noise's clock changed."),
  'because.swapped': word('swapped', 'A quiet image drawn into targets swapped in.'),
  'because.forced': word('forced', "The still pose's measurement asked it."),

  'cause.sceneWritten': word(
    'scene written',
    'The page wrote a pose, a visibility or a light of the scene.',
  ),
  'cause.sceneReshaped': word('scene reshaped', 'The page added, removed or moved a node.'),
  'cause.diagnosticView': word('view mode', 'The diagnostic view mode changed.'),
  'cause.materialChanged': word('material changed', 'The page changed a material.'),
  'cause.shadingModels': word('shading models', 'The shading models changed.'),
  'cause.sceneLights': word('lights set', 'The page set the lights.'),
  'cause.lightPictures': word('light pictures', "A rect light's picture was written."),
  'cause.fogVolumes': word('fog volumes', 'The page set the fog volumes.'),
  'cause.posesMoved': word('poses moved', 'The engine moved poses.'),
  'cause.verticesRewritten': word('vertices rewritten', 'The engine rewrote vertices.'),
  'cause.placementsMoved': word('placements moved', 'The engine moved placements.'),
  'cause.placementsGrown': word('placements grown', 'The placement table grew.'),
  'cause.placementsComposed': word('placements composed', 'The placements were composed again.'),
  'cause.cameraCut': word('camera cut', 'Another camera, or a cut of the view history.'),
  'cause.viewMoved': word('view moved', "The view's pose, projection or viewport changed."),
  'cause.viewQuality': word('view quality', "The view's depth range or quality changed."),
  'cause.viewPlaced': word('view placed', 'The main view was placed elsewhere on its canvas.'),
  'cause.simpleLights': word('simple lights', 'The simple lights changed.'),
  'cause.skyFaceWaiting': word('sky face waiting', 'A face of the sky cube waits to be drawn.'),
  'cause.skyQuality': word('sky quality', "The sky's quality settings changed."),
  'cause.skyModule': word('sky module', 'The sky module gave other parts, or was turned off.'),
  'cause.skyCubeLanded': word(
    'sky cube landed',
    "A sky light's cube is made whole with a new light, or let go.",
  ),
  'cause.blueNoiseLanded': word(
    'blue noise landed',
    "The blue noise's file was read into its texture, or refused.",
  ),
  'cause.reflectionDrawn': word('mirror drawn', 'A planar reflection was drawn.'),
  'cause.reflectionChanged': word('mirror changed', "A planar reflection's settings changed."),
  'cause.markedDepthMoved': word('marked depth jitter', "The marked depth's jitter moved."),
  'cause.referenceReleased': word('reference over', 'A reference capture gave the view back.'),
  'cause.shadowOrigin': word('shadow origin', "The shadows' origin moved."),
  'cause.captureAccumulation': word('capture accumulation', 'A capture accumulates its images.'),
  'cause.targetsMade': word('targets made', 'The image targets were made again.'),
  'cause.cameraPost': word('camera post-process', "The camera's post-process settings changed."),
  'cause.reflectionRecapture': word(
    'reflections recaptured',
    'The page asked the cube captures again: the view drawn once to start them.',
  ),
  'cause.taaLevel': word('TAA level', "The temporal antialiasing's level changed."),
  'cause.taaRigged': word('TAA rigged', 'The temporal antialiasing was set up again.'),
  'cause.vertexPoolGrown': word('vertex pool grown', 'The vertex pool grew.'),
  'cause.inspection': word('inspection', 'An inspection changed.'),
  'cause.litProgram': word('lit program', "The lit image's program changed."),
  'cause.reflectionPrograms': word(
    'reflection programs',
    'The programs of a planar reflection or a cube capture landed.',
  ),
  'cause.cubeCaptured': word('cube captured', 'A cube capture made its cube.'),
  'cause.captureDue': word(
    'capture due',
    'An engine capture can start: the slot it waited for is free, or the one before was refused.',
  ),
  'cause.cloudPrograms': word('cloud programs', "The programs of the view's clouds landed."),
  'cause.feedbackVariant': word('feedback variant', 'The texture feedback changed its variant.'),
  'cause.catalogueCover': word('catalogue cover', "The catalogue's cover changed."),
  'cause.worldCover': word('world cover', "The world's cover changed."),
  'cause.materialGraphs': word('material graphs', 'Material graphs changed.'),
  'cause.targetsResized': word('targets resized', 'The image targets were resized.'),
  'cause.textureColor': word('texture colour', "A texture's colour changed."),
  'cause.tilesServed': word('tiles served', 'Texture tiles arrived.'),
  'cause.layersGrown': word('layers grown', 'The coplanar layers were granted more slots.'),
  'cause.layersRetried': word(
    'layers retried',
    'The coplanar layers the device refused were asked again.',
  ),
  'cause.bounceSwitched': word('bounce switched', 'The bounced light was switched.'),
  'cause.viewProbes': word('view probes', 'The view probes changed.'),
  'cause.bounceProbes': word('bounce probes', "The bounce's probes changed."),
  'cause.memoryBudget': word('memory budget', 'The memory budget changed.'),
  'cause.texturePoolGrown': word('texture pool grown', 'The texture pool grew.'),
  'cause.cutReleased': word('cut released', 'Geometry of the cut was released.'),
  'cause.residentSynced': word('resident synced', 'The resident geometry was synced.'),
  'cause.clearColor': word('clear colour', 'The clear colour changed.'),
  'cause.textureAppended': word('texture added', 'A texture was added.'),
  'cause.textureReleased': word('texture released', 'A texture was released.'),
  'cause.pageLanded': word('page landed', 'A geometry page arrived.'),
  'cause.pageDropped': word('page dropped', 'A geometry page was dropped.'),
  'cause.pageResidence': word('page residence', "A page's residence changed."),
  'cause.cutAdopted': word('cut adopted', 'A new cut of the geometry was adopted.'),
  'cause.cutFrozen': word('cut frozen', 'The cut was frozen or let go.'),
  'cause.deviceGone': word('device gone', 'The GPU device was lost.'),
  'cause.coverPending': word('cover pending', 'A cover waits to be drawn.'),
  'cause.renderScale': word('render scale', 'The render scale changed.'),
  'cause.worldCells': word('world cells', "The world's cells changed."),
  'cause.blendPipelines': word('blend pipelines', 'Blend pipelines were made.'),
  'cause.sortedBuffers': word(
    'sorted buffers',
    "The device answered the sorted translucency's buffers: the image takes them, or asks again with fewer samples.",
  ),
  'cause.settingsWritten': word('settings written', 'A setting the image reads was written.'),
  'cause.shadowSetLost': word('shadow set lost', 'A set of shadow pages was lost.'),
  'cause.shadowNodes': word(
    'shadow nodes',
    'The shadow maps asked more nodes than their budget: their pages are drawn again under a larger one.',
  ),
  'cause.skinTable': word('skin table', 'The skinning table changed.'),
  'cause.volumePrograms': word('volume programs', 'Volume programs changed.'),
  'cause.volumeGrid': word('volume grid', 'A volume grid changed.'),
  'cause.hairStrands': word('hair strands', 'Hair strands changed.'),
  'cause.rayTracing': word(
    'ray tracing',
    "The scene's acceleration structures were read, or their read failed.",
  ),
  'cause.distanceFieldBuilt': word(
    'distance field built',
    "A mesh made at run time had its distance field built: the scene's traces meet it.",
  ),
  'cause.bakedLightVolume': word(
    'baked light volume',
    "The scene's baked light volume was read again once its module started.",
  ),
  'cause.programLanded': word(
    'program landed',
    'A program the image was drawn without while it compiled landed: the image is drawn with it.',
  ),
  'cause.animation': word('animation', 'A clip advanced.'),
  'cause.physics': word('physics', 'A body stepped.'),
  'cause.invalidate': word('invalidate', 'The page asked an image: world.invalidate().'),
}

/** @internal The keys the English words name: what the tests hold to the engine's names. */
export const statsWordKeys = (): readonly string[] => Object.keys(STATS_WORDS)

/** The label and hint of `key`: the page's `words` over the English ones, and for a key neither
 *  names (a GPU pass's own name, a counter the engine added) the key's last part spelled out. */
export function statsWord(key: string, words?: StatsWords): { label: string; hint: string } {
  const english = STATS_WORDS[key]
  const spelled = key.slice(key.lastIndexOf('.') + 1).replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  return {
    label: words?.[key]?.label || english?.label || spelled,
    hint: words?.[key]?.hint ?? english?.hint ?? '',
  }
}

/** `label` without its `Trillion3D ` prefix and trailing ` v<digits>`, its separators kept. */
const withoutAffixes = (label: string) =>
  label.replace(/^Trillion3D\s+/i, '').replace(/\s+v\d+$/i, '')

/** The hint of `pass.<name>`, else of each shorter run of its first words, the longest first: a
 *  pass of a family (`pagedShadow render cull`, `material shading 12`, `page install copy`) with no words
 *  of its own takes its family's (`pagedShadow`, `material shading`, `page install`). */
function passHint(short: string, words?: StatsWords) {
  for (let name = short; name; name = name.slice(0, Math.max(0, name.lastIndexOf(' ')))) {
    const said = words?.[`pass.${name}`]?.hint ?? STATS_WORDS[`pass.${name}`]?.hint
    if (said !== undefined) return said
  }
  return undefined
}

/** @internal The words key of a GPU pass named `label`: `pass.<short name>`, the label's
 *  `Trillion3D ` prefix and version dropped, `._-` as spaces. */
export const passWordKey = (label: string) =>
  `pass.${withoutAffixes(label)
    .replace(/[._-]+/g, ' ')
    .trim()}`

/** The label and hint of a GPU pass named `label`: the words of `pass.<short name>` (the page's over
 *  the English), the short name itself when none names it; with no hint of its own, its family's
 *  (`passHint`). */
export function statsPassWord(label: string, words?: StatsWords): { label: string; hint: string } {
  const short = passWordKey(label).slice('pass.'.length)
  const own = words?.[`pass.${short}`]?.label ?? STATS_WORDS[`pass.${short}`]?.label
  return { label: own ?? short, hint: passHint(short, words) ?? '' }
}
