//! An instance, what the merged layers take of its source and its cooking.
use super::*;
use crate::compiler::source::node_transform::Mat4;
use crate::compiler::tables::partition::{Follow, HlodNode};
use crate::hlod::flatten::merge::Taken;
use crate::hlod::{chain::builds, chain::bundles, chain::SourceCover};

/// One primitive of one placed object: its HLOD 0 cell, its material, its world matrix, the
/// source cover it places, whether its object stands as itself in every actor its chain builds
/// (`HLOD_INSTANCE_MARK`, `builds::instanced`), the published node placing it — the primitives of
/// one node one object, its mesh placed whole —, that node's mesh, by its published rank, and, for
/// an instanced skinned object, the item of the animation banks it plays (`track`), its matrix
/// then its skin frame's world. An object that moves (`follow`) stands as itself in every actor,
/// its row hanging where its cell row does, its matrix its world at rest, which bounds its cells.
pub(crate) struct Instance<'a> {
    pub hlod: usize,
    pub material: Option<u64>,
    pub matrix: Mat4,
    pub cover: &'a SourceCover,
    pub instanced: bool,
    pub node: usize,
    pub mesh: u64,
    pub track: Option<usize>,
    /// What its row stands on when it moves (`Follow`): its actors' row follows that node.
    pub follow: Option<Follow>,
    /// The fallback mesh of its mesh, by its published rank (`source/fallback.rs`), where it has
    /// one: what its row stands on in the actors of an instanced layer without a cluster DAG.
    pub fallback: Option<u64>,
}

impl Instance<'_> {
    /// Which source primitive it places: its cover's address, every copy's alike.
    pub(crate) fn source(&self) -> usize {
        std::ptr::from_ref(self.cover) as usize
    }
}

/// What the job's merged layers take of their sources (`merge::Lods`): the largest screen size the
/// layers taking `Calculate` take their LOD at (`lodScreenSize`) — the finest cut any takes of a
/// source, whatever its level and its placement; a LOD's screen size is its mesh's own —, and
/// whether any takes the fallback (`Lowest`). Every merged layer reads its cell's original
/// objects. `None` when the job has no merged layer.
pub(crate) fn merged_lods(o: &Options) -> Option<Taken> {
    let hlod = o.hlod.as_ref().ok()?;
    let merged = || (hlod.layers.iter()).filter(|layer| layer.builder == crate::HlodBuilder::Merge);
    let takes = |selection: crate::HlodLodSelection| {
        merged().filter(move |layer| layer.lod_selection == selection)
    };
    let calculate = takes(crate::HlodLodSelection::Calculate)
        .map(|layer| layer.merging.lod_screen_size)
        .reduce(f64::max);
    let lowest = takes(crate::HlodLodSelection::Lowest).next().is_some();
    (calculate.is_some() || lowest).then_some(Taken { calculate, lowest })
}

/// An HLOD actor's atlas baked at a lower side than its layer's sizing asked: at that side it would
/// hold more bytes than an atlas may (`merge::MAX_HLOD_ATLAS_BYTES`).
const ATLAS_LOWERED: &str = "hlod-atlas-lowered";

/// The world report's field naming the key of every job of its HLOD cells (`builds::Prepared`).
pub(crate) const CELL_KEYS: &str = "cellKeys";

/// The binary — each HLOD cell's head and finer bundles, then their index (`cell_records.rs`,
/// `cell_index.rs`) — and the table over it, with the cook report.
pub(crate) struct Cooked {
    pub payload: Vec<u8>,
    /// The binary's fingerprint, as the table states it.
    pub payload_sha256: String,
    pub table: Vec<u8>,
    pub report: Value,
    /// The world's trees for ray tracing (`traced.rs`), none when no actor holds a triangle.
    pub ray_tracing: Option<crate::ray_tracing::WorldTrees>,
    /// The materials, by glTF rank, whose graph does not compile on the device, left out of the
    /// bakes the cook ran, each with the device's reason (`Library::graphs_told`): none where no
    /// cell was built.
    pub graphs_left_out: BTreeMap<u64, String>,
}

/// The world's HLOD layers of `instances` over the chain of HLOD cells `tree`, built by `builder`,
/// and their actors, each cell's head naming the `objects` it holds; `materials` are the published
/// scene's, those the actors of a merged layer wear. The jobs are `prepared`'s, each one the
/// compile cache keeps read back (`builds::Prepared`); the report names every job's key
/// (`cellKeys`), which the cache's prune keeps.
pub(crate) fn cook(
    instances: &[Instance],
    (tree, objects): (&[HlodNode], &ChainObjects),
    (builder, materials): (&builds::Builder, &[Value]),
    prepared: builds::Prepared,
) -> Result<(Cooked, Vec<builds::Actor>)> {
    let keys = prepared.keys();
    let (mut world, actors, rows, failures, measures) =
        builds::world_dag(instances, tree, builder, prepared)?;
    let ray_tracing =
        super::traced::ray_tracing((&world, tree), &actors, (materials, builder.sky))?;
    let mut cooked = bundles::pack_world(&mut world, (tree, &rows, objects), builder.hlod)?;
    cooked.ray_tracing = ray_tracing;
    // Per HLOD level from 0, as the measures count them (`Measures`).
    let per_layer = |f: &dyn Fn(&builds::Actor) -> usize| -> Vec<usize> {
        (0..measures.stages.len())
            .map(|level| {
                (actors.iter().filter(|a| tree[a.cell].actor_level == level))
                    .map(f)
                    .sum()
            })
            .collect()
    };
    cooked.report["actorTriangles"] = json!(per_layer(&|a| a.triangles));
    // A voxel actor's voxels and bricks, per level apart from the meshes' triangles.
    cooked.report["actorVoxels"] = json!(measures.voxels);
    cooked.report["actorBricks"] = json!(measures.bricks);
    cooked.report["actors"] = json!(per_layer(&|_| 1));
    // The objects standing as themselves in each level's actors: their rows, nothing built.
    let mut actor_rows = vec![0usize; measures.stages.len()];
    for (cell, placed) in rows
        .iter()
        .enumerate()
        .filter(|(_, placed)| !placed.is_empty())
    {
        actor_rows[tree[cell].actor_level] += placed.len();
    }
    cooked.report["actorRows"] = json!(actor_rows);
    cooked.report["atlasTextures"] = json!(actors.iter().map(|a| a.images().len()).sum::<usize>());
    // Every cell whose actor could not be made, with the reason: none is dropped unsaid.
    cooked.report["actorFailures"] = json!(failures
        .iter()
        .map(|(layer, cell, reason)| json!({"layer": layer, "cell": cell, "reason": reason}))
        .collect::<Vec<_>>());
    // The key of every job, kept in the compile cache under it, which the prune keeps while a
    // published manifest names it (`compiler/cache/prune.rs`); none without a cache.
    if !keys.is_empty() {
        cooked.report[CELL_KEYS] = json!(keys);
    }
    // Every cell whose atlas its bytes lowered, the side asked and the side baked: the job went on.
    cooked.report["atlasLowered"] = json!((measures.lowered.iter())
        .map(
            |&(layer, cell, [asked, baked])| json!({"code": ATLAS_LOWERED, "layer": layer,
            "cell": cell, "asked": asked, "baked": baked})
        )
        .collect::<Vec<_>>());
    cooked.report["metrics"] = measures.metrics(builder.library.lays.counts());
    // The graphs the cook read, and those of them it compiled on the device, refused or not — one
    // known from an earlier compile costing none —: none where no cell is built nor a layer bakes.
    let (left_out, [read, checked]) = builder.library.graphs_told();
    cooked.report["metrics"]["hlodGraphsRead"] = json!(read);
    cooked.report["metrics"]["hlodGraphsChecked"] = json!(checked);
    cooked.graphs_left_out = left_out;
    Ok((cooked, actors))
}
