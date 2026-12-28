# Site pages in Chrome

Part of [Benchmarks and measurement](../README.md).

    node bench/runner/sitePlay/sitePlay.ts --page <example> [--paths <step>,…] [--passes 3] [--warm 10]
         [--engine site|<checkout> [--dirty]|<commit>] [--reload] [--details] [--lock <file>] [--lang fr]
         [--width 1566 --height 1054 --dpr 2] [--turn <canvas heights>] [--timeout 1800]
         [--view <view>,… --series <everyMs>,<forMs> [--definition 720|native]]
         [--on-battery] [--alloc-gap <GB>|off] [--port 0] [--isolation on|off] [--site <dir>] [--out <dir>]

The frame cadence a viewer judges exists only in a browser on its display: the Dawn bench's clock is
virtual. This command plays one example page of the site (`<site>/dist/site/examples/<page>.html`,
the site's checkout `--site`, else `$TRILLION3D_SITE`, else `Trillion3D-Site` beside the main
checkout) in the system's Chrome, visible, in ONE tab sized to the boss's display by default (the
page's canvas fills its viewport: 1566 × 1054 CSS px at ratio 2), opened once with
`?workbench&lang=<lang>`: the stats panel opens on its why tab and publishes its instruments
(`window.__workbench`, the site's `site/examples/kit/stats.ts`). The details window is then open,
so the GPU is timed on every image, as when a viewer opens Details.

- **The engine.** `site` (the default) serves the site's built tree as it stands, read only. A
  checkout (`--engine <dir>`, refused with changed engine files unless `--dirty`) or a commit of this
  repository (read out of git, no worktree made) is played from a scratch tree under
  `.mesure/site-play/<stamp>/pages`: every entry of the built site linked, never copied, beside a
  `runtime/` built from that engine the site's way (`sitePlay/runtime.ts`: the pages' entries read
  in the site's `scripts/docs/build-runtime.ts`, the workers and resources from that engine's own
  lists, `scripts/build/workers.ts`, `build-bundle.ts` and `built-resources.ts` — an engine older
  than them is refused —, one flat folder, each worker standalone beside the pages; the portal is
  left out); removed at the end. The site's repository
  is never written, its `.engine` never repointed. The site must be built (`dist/site`).
- **The machine.** Refused on battery (`pmset -g batt`; `--on-battery` plays), or when the GPU
  driver's allocation passes its use by more than 24 GB (`ioreg`; `--alloc-gap <GB>|off`): this
  machine's driver wedged at 28 to 34 GB after device losses. The others' GPU use is read and
  printed, `DISTURBED` past 30 %. The bench's GPU lock and `--lock <file>` are held throughout and
  released on every exit; the page is served on a port of its own (4220, the site session's, is
  refused), cross-origin isolated as the site serves it.
- **Ready, warm.** The page is ready at the panel's own `ok` (mounted, no fault, its world drawn, its
  time reader reading, a window read: 3 minutes at most), then warmed 10 s (`--warm`).
- **Paths.** `--paths`, comma separated, each name once (default `idle`):
  `<control>[:<seconds>]` presses the page's control of that key, found by its label in the page's
  words (`examples/i18n/<lang>.json`), read 10 s by default; `<control>:moving` reads while the view
  moves, for a camera path whose length on the clock is its frames over the frame rate (a
  long-district path steps 1/60 s a frame), ended at the first panel window whose main images none
  moved (`viewMoved`), 300 s at most; `turn[:<seconds>]` turns the view a full turn in its first
  second by a pointer drag (one canvas height on an orbit, two on a person's head, in strokes that
  stay on the canvas with the pointer lock refused meanwhile; another camera needs `--turn <canvas
heights>`), read 2 s by default; `idle[:<seconds>]` does nothing;
  `set:<key>=<value>[+<key>=<value>…][:<seconds>]` gives the page's settings — a slider, a list, a
  toggle (`true` or `false` alone), a colour — those values in its panel, by their labels, each read
  back (`sitePlay/settings.ts`): a value its field does not hold as asked — a slider's clamped or
  rounded to its step, a colour the browser reads as black, a choice the list lacks — is refused by
  name, nothing given. It lets the regime take hold 4 s, then reads it 10 s by default; it is named
  by its settings (`gpuLoad=64+cpuLoad=8`). Before every path, the page's settings are put back to
  their values as the page loaded (read once a load), a `set` path's own over them, and let take
  hold 4 s where any changed: no path plays with what an earlier one gave — the `idle` of
  `set:cpuLoad=36,idle` is read with no script load —; the report says what each pass played with
  (`played`). Each path begins with the panel's reset (↺): its windows hold that path alone.
- **A chart.** `--chart <id>` plays the page of an engine chart (`bench/kit/charts/`, `chartPage.ts`)
  instead of an example: built over the runtime the play builds, under `engine-charts/` of its
  scratch tree, from this checkout's engine by default (`--engine <checkout>|<commit>` another; never
  the site's built tree, whose debug page draws the charts of the site's own bundle, not the chosen
  engine's). The cadence chart's proof is one play and its check,
  a `set` path each pair of the loads `CADENCE_LOADS` lists (`cadencePaths`, which the check's test
  holds the command to); the check refuses by name a report that proves nothing of the chart —
  another page's, a play that stopped, a path with no pass, a pair of loads no path plays, a pass
  under 30 images a second at a resolution the engine may not lower: its rule of a resolution at its
  floor under 30 reads the bounds of the resolution the report says the page asked, and the chart's
  page asks what a page of the site asks, no render scale — the engine's own, guarded: lowered
  toward the floor of `'auto'` under 30 images a second, read as `'auto'` is:

      node bench/runner/sitePlay/sitePlay.ts --chart cadence --passes 1 --paths \
        set:gpuLoad=0+cpuLoad=0,set:gpuLoad=0+cpuLoad=8,set:gpuLoad=0+cpuLoad=36,set:gpuLoad=64+cpuLoad=0,set:gpuLoad=64+cpuLoad=8,set:gpuLoad=64+cpuLoad=36,set:gpuLoad=256+cpuLoad=0,set:gpuLoad=256+cpuLoad=8,set:gpuLoad=256+cpuLoad=36
      node bench/runner/charts/cadenceCheck.ts .mesure/out/site-play/<stamp>-cadence.json

- **Passes.** Every path in turn, `--passes` times (3), all in the one page load (`--reload` loads the
  page again before each later pass). A device loss (`WEBGPU_LOST` on the console), a crash,
  `--timeout` or any refusal stops the play at once: what was read is written, the panel's report of
  that moment as `stopped.json`, the page never reloaded. A scene cache the page cannot read stops
  it too, with the cause (`SITE_PLAY_CACHE`: the file refused, or failed by the network for 5 s
  with no answer, or the engine's error).
  The tab is parked on the server's blank page before Chrome closes.
- **Pictures.** `--view <view>,… --series <everyMs>,<forMs>`: after the timed passes, one pass per
  view, chosen in the panel's view list (a view the panel does not offer is refused before the first
  pass), each path played again with the panel's own series running from its start (a picture every
  `everyMs` for `forMs`, at `--definition`, 720 by default); the PNGs and their `index.json` under
  `<run>/pictures/pictures-<view>-<path>/`. `--passes 0` takes the pictures alone. A pass of pictures
  costs frames: its figures are no cadence reading.

The mission's pages (`<main>` the main checkout; `--engine .worktrees/<branch>` plays a branch):

    # long-district, its five camera paths, each read while it moves
    node bench/runner/sitePlay/sitePlay.ts --page long-district --lock <main>/.loop/gpu.lock \
      --paths forwardRun:moving,fastStrafe:moving,slowPan:moving,rotation:moving,highOrbit:moving
    # its view turned a full turn in a second, read 3 s
    node bench/runner/sitePlay/sitePlay.ts --page long-district --paths turn:3 --lock <main>/.loop/gpu.lock
    # ragdoll-wall-slide: a shove read 6 s; then the wall in five views during a shove
    node bench/runner/sitePlay/sitePlay.ts --page ragdoll-wall-slide --paths push:6 --lock <main>/.loop/gpu.lock
    node bench/runner/sitePlay/sitePlay.ts --page ragdoll-wall-slide --paths push:6 --passes 0 \
      --view shadows,taa-validity,taa-motion,indirect-diffuse,frame-difference --series 100,3000 \
      --lock <main>/.loop/gpu.lock
    # ragdoll-bump-and-sweep: its blow played by its `go` control
    node bench/runner/sitePlay/sitePlay.ts --page ragdoll-bump-and-sweep --paths go:6 --lock <main>/.loop/gpu.lock

**The report**, `.mesure/out/site-play/<stamp>-<page>.md` and `.json`, beside the folder
`<stamp>-<page>/`: the panel's JSON per path and pass (`pass<k>-<path>.json`, what its JSON button
saves), `stopped.json`, the pictures. The Markdown gives the setup (engine and its commit, site,
Chrome, display, machine), then **the levels** the play ran at: what the panel's report says its
world draws at (`quality`, schema `trillion3d-stats/3`: the preset, `auto` or `custom` included,
what the hardware benchmark found, each group's level, the resolution asked, the last image's size
and render scale), read as each path begins and as it ends, the reads set by set; under each set,
the Node bench's line that draws its levels, to paste before `node bench/dawn/run.ts …` — the level
most groups are at as `BENCH_QUALITY` (the coarsest among equals), the other groups over it in
`BENCH_QUALITY_GROUPS`, each group then at the browser's level whatever the benchmark finds in Node
(the bench's resolution stays its own: `--scale`, `--display`). The play prints these lines last
on its console; its JSON (`trillion3d-site-play/2`) holds each read's `quality` as it began and
ended, and the sets (`levels`, each with its `bench` line). Then per path a row per pass:

- `images read`: the images of the path, in the seconds read. A path's images are those drawn from
  its press to its end on the world's clock (`TimeImage.atMs`); the world's start on the page's clock
  is bounded from the panel's windows, so a path's edges are exact within a frame or two;
- `interval p50`, `p95`, `max`: the frame interval of the drawn images (a held image draws none);
  `images/s`: 1000 over the mean interval, as the panel says it;
- `GPU p50`, `GPU p95`, `CPU p50`, `CPU p95`: the images that measured them, side by side, never
  added;
- `limited by`: what the panel said limited the frame in each second of the path, counted over its
  windows (`frame.bound`: the GPU, the CPU, or what the loop counted leaving refreshes out);
  `refreshes`, `wait`: the panel's own rule over the whole path (`explainWindow`:
  refreshes of the median interval, the mean interval less the busier processor's mean);
- `kinds`: the images by verdict (drawn, still, held on an answer, …); `end read`: whether the panel's
  window holding the path's end landed (if not, its last images are missing);
- `median (spread)`: each figure's median over the passes and their spread, the lowest to the
  highest over the median. **REPLAY** flags a path whose interval median or 95th percentile spreads
  past 5 %: play it again before reading it;
- the levels of each set of passes (groups and resolution asked: another preset or benchmark that
  gives the same levels is one reading). Passes at different levels, or a pass whose levels changed
  while it played, are **REFUSED** by name (`SITE_PLAY_LEVELS`): no median, no spread, no replay
  flag — a level's change is never read as noise; the JSON's `across` is then `null`. An engine
  whose report holds no quality (`trillion3d-stats/2`) is compared as before, said **LEVELS
  UNREAD**;
- the fields beyond: every field of the panel's images and windows the play does not read by name
  (the pace's state, as the engine adds it), summarised per pass where it stands, by its path: a
  number's median, 95th percentile and sum over the pass's images or windows, a word's counts.
