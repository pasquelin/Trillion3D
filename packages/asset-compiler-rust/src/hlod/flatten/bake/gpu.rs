//! The atlases baked on the GPU, on the compile's one device (`flatten/gpu.rs`): each job packs and
//! uploads its own scene while others run, only its submissions and read-backs take the device's
//! turn. A bake is one compute pass over the texels the CPU rasterized, each read from the
//! sources by the one program of `shade.wgsl` — each texture filtered over a footprint, wrapped as
//! its sampler wraps it, a normal map bent in the engine's frame turned by its UV transform
//! (`frame.wgsl`, printed from the engine's WGSL by `scripts/build/generate-shared-rules.ts`) —,
//! a translucent source seen through or not (`../seen.rs`):
//! - an approximated shell's atlas, its interior texels read through the views of the sources
//!   (`capture.wgsl`, `../capture.rs`); the CPU rasterizes the shell in atlas space first — which
//!   texel a triangle covers, the gutter around each chart (`uv::raster`) — and fills the holes
//!   and the gutter after (`atlas`);
//! - a merged entry's tile, each covered texel read from the triangle that covers it
//!   (`tile.wgsl`, `tiles.rs`, `merge/tile.rs`), a translucent one over what the ray from it
//!   inward meets among the merged mesh.
//!
//! A source drawn by a material graph is read through its graph (`graph.wgsl`): the program is
//! then the library's own, the bake's shaders with the code of its graphs that compile
//! (`sources::graphs`), made once for the library and kept with the device by its text, the
//! latest few (`Device::keyed_passes`); a program reading none holds no graph's context nor calls
//! (`no_graph.wgsl`).
//!
//! What decides a texel's place stays exact and cheap, the reading of the sources, the cost of the
//! bake, moves to the GPU. A library's texture chains are uploaded once and held until it drops
//! (`chains`); every buffer of a bake is destroyed when it ends.
//!
//! A baked texel's bytes follow the GPU's arithmetic: two GPUs may part by a unit in a byte, one
//! GPU always bakes the same bytes.
use super::capture::Views;
use super::sources::{Library, Sources};
use super::{Flat, Maps};
use crate::hlod::flatten::gpu::{counted, device, held_bytes, Device, Passes, Program, Source};
use std::sync::Arc;
use trillion3d_page_codec::proxy::bvh::Node;
mod chains;
mod frames;
mod layout;
mod records;
mod run;
mod scene;
mod surfaces;
mod tiles;
pub(crate) use chains::Pages;
pub(crate) use layout::STORAGE_BUFFERS;
pub(crate) use records::SOURCE_WORD_BYTES;
pub(crate) use tiles::{Laid, Tile, TRIANGLE_WORD_BYTES};

/// The passes of the program, in the order of its source: a shell's `capture`, a merged entry's
/// `tile`.
const PASSES: &[&str] = &["capture", "tile"];

/// The place of the pass `name` among `PASSES`; a name the program does not list stops the build.
const fn place(name: &str) -> usize {
    let (wanted, mut at) = (name.as_bytes(), 0);
    while at < PASSES.len() {
        let listed = PASSES[at].as_bytes();
        let mut k = 0;
        while k < wanted.len() && k < listed.len() && wanted[k] == listed[k] {
            k += 1;
        }
        if k == wanted.len() && k == listed.len() {
            return at;
        }
        at += 1;
    }
    panic!("a pass the bake's program does not list")
}

const CAPTURE: usize = place("capture");
const TILE: usize = place("tile");

/// The bake's program: its WGSL (`program`), its bindings (`layout::bindings`), its two passes.
pub(crate) fn source(graphs: Option<&str>) -> Source {
    Source {
        label: "HLOD bake",
        wgsl: program(graphs),
        bindings: layout::bindings(),
        passes: PASSES,
    }
}

/// The bake's WGSL: the prelude and its shaders, then, for a library reading graphs, the graphs'
/// context and calls (`graph_context.wgsl`, `graph.wgsl`) and the graphs' code and dispatch
/// (`graphs`, `sources::graphs`) — the very module a graph's code is checked in before it joins a
/// library's —, else what the shaders call of the graphs in a program reading none
/// (`no_graph.wgsl`).
fn program(graphs: Option<&str>) -> String {
    let prelude = layout::prelude();
    let mut wgsl = [
        prelude.as_str(),
        include_str!("../gpu/scene_words.wgsl"),
        include_str!("gpu/scene.wgsl"),
        include_str!("gpu/capture.wgsl"),
        include_str!("gpu/tile.wgsl"),
        include_str!("gpu/walk.wgsl"),
        include_str!("gpu/shade.wgsl"),
        include_str!("gpu/layers.wgsl"),
        include_str!("gpu/frame.wgsl"),
        include_str!("gpu/texture.wgsl"),
    ]
    .concat();
    match graphs {
        Some(graphs) => {
            wgsl += include_str!("gpu/graph_context.wgsl");
            wgsl += include_str!("gpu/graph.wgsl");
            wgsl += graphs;
        }
        None => wgsl += include_str!("gpu/no_graph.wgsl"),
    }
    wgsl
}

/// The texels `rows` of the shell `flat` — per row, each texel's column and row (`x | y << 16`),
/// its shell triangle and its second and third weights' bits — read through `views` of `sources`,
/// a translucent source seen through when `seen_through` (`super::seen`), their rays walking the
/// tree `nodes` over them, the chains `library` holds read from its pages, each texel's result
/// handed to `write` with its sample as its batch returns: its base word (sRGB colour,
/// roughness), normal word (tangent-space normal, metallic), a word holding whether a view sees it
/// in its first bit, its specular byte in its second byte and its emission's blue at half
/// precision in its upper half, and a word of its emission's red and green at half precision.
/// Stops when the library's cancel token is raised.
pub(super) fn bake(
    flat: &Flat,
    (sources, library): (&Sources, &Library),
    (nodes, views, seen_through): (&[Node], &Views, bool),
    rows: &[Vec<[u32; 4]>],
    write: &mut dyn FnMut([u32; 4], [u32; 4]),
) -> crate::Result<()> {
    let mut land = |sample: [u32; 4], result: &[u32; 4]| write(sample, *result);
    run_pass::<[u32; 4]>(
        library,
        CAPTURE,
        rows,
        |graphs| scene::Scene::captured(flat, sources, (nodes, views, seen_through), graphs),
        &mut land,
    )
}

/// The passes of the program of `library`'s graphs, made once for the library on `device` and kept
/// with it by its text (`Device::keyed_passes`): none where it reads no graph, or where that
/// program does not compile though each graph compiled alone — its graphs then left out, the
/// device's reason kept for the stage to tell (`Library::graphs_told`), every surface baked as its
/// glTF material holds it, as Unreal falls back to the default material.
fn graph_passes(library: &Library, device: &Device) -> Option<Arc<Passes>> {
    let program = library.graph_program()?;
    let made = || device.keyed_passes(&program.key, || source(Some(&program.text)));
    program.passes.get_or_init(made).as_ref().ok().cloned()
}

/// The pass `pass` of the bake's program over the texels `rows`, against the scene `scene` makes
/// once the library's pages are bound — its surfaces drawn by their graphs where the program reads
/// them —, each texel's result handed to `write` with its sample as its batch returns. Nothing
/// runs, and no device is taken, where no row holds a texel.
fn run_pass<O: bytemuck::Pod>(
    library: &Library,
    pass: usize,
    rows: &[Vec<[u32; 4]>],
    scene: impl FnOnce(bool) -> crate::Result<scene::Scene>,
    write: &mut dyn FnMut([u32; 4], &O),
) -> crate::Result<()> {
    if rows.iter().all(Vec::is_empty) {
        return Ok(());
    }
    let device = device()?;
    // A library reading graphs runs its own program; any other, and one whose program does not
    // compile, the bake's one.
    let graphs = graph_passes(library, device);
    let passes: &Passes = match &graphs {
        Some(passes) => passes,
        None => device.passes(Program::Bake, || source(None))?,
    };
    let pages = library.pages()?;
    run::run(
        device,
        (passes, pass),
        (scene(graphs.is_some())?, &pages),
        rows,
        &library.cancelled,
        write,
    )
}

/// The bytes a bake of `texels` texels over `triangles` source triangles holds on the device,
/// counted (`counted`): its scene's words, `words` bytes of each triangle, twice — the queue's
/// staging and the buffer they go to (`run`) —, and its batches, `O` each result.
fn device_bytes<O>(words: usize, (triangles, texels): (usize, usize)) -> usize {
    let scene = triangles.saturating_mul(2 * words);
    counted(scene.saturating_add(held_bytes(run::sample_bytes::<O>(), texels)))
}

/// What a shell's or a simplified layer's capture bake holds on the device (`device_bytes`).
pub(crate) fn captured_device_bytes(triangles: usize, texels: usize) -> usize {
    device_bytes::<[u32; 4]>(SOURCE_WORD_BYTES, (triangles, texels))
}

/// What a merged entry's tile bake holds on the device (`device_bytes`).
pub(crate) fn tiled_device_bytes(triangles: usize, texels: usize) -> usize {
    device_bytes::<Tile>(TRIANGLE_WORD_BYTES, (triangles, texels))
}

/// The texels `rows` of a merged entry's tile — per texel, its column and row (`x | y << 16`), its
/// triangle's slot among `sources` and its second and third weights' bits —, each read from the
/// triangle that covers it: the triangles `laid` places in the entry's image, the tree `nodes`
/// over `sources` walked by the rays of the texels of an entry seen through (`behind`), the chains
/// `library` holds read from its pages, `maps` the images baked. Each texel's words (`Tile`)
/// handed to `write` with its sample as its batch returns. Stops when the library's cancel token
/// is raised.
pub(crate) fn bake_tile(
    (sources, nodes): (&Sources, &[Node]),
    laid: &[Laid],
    (library, maps, behind): (&Library, Maps, bool),
    rows: &[Vec<[u32; 4]>],
    write: &mut dyn FnMut([u32; 4], &Tile),
) -> crate::Result<()> {
    run_pass(
        library,
        TILE,
        rows,
        |graphs| scene::Scene::tiled((sources, nodes), laid, (maps, behind), graphs),
        write,
    )
}
