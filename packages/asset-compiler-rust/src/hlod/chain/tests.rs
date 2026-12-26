//! The world's HLOD on a synthetic world. A tile is 1 km square and holds 4 × 4 objects, each a
//! bumped plate lying down and a smaller one standing, two primitives of two materials, their source
//! covers taken from their real DAG. The world is 2 × 2 tiles, one HLOD 0 cell per tile.
#[cfg(test)]
pub(crate) mod attributes;
mod balls;
#[cfg(test)]
mod coarser;
#[cfg(test)]
pub(crate) mod culling;
#[cfg(test)]
pub(crate) mod decoded;
mod decoded_index;
#[cfg(test)]
pub(crate) mod fallback;
mod heads;
#[cfg(test)]
mod incremental;
#[cfg(test)]
mod kept;
#[cfg(test)]
mod lays;
#[cfg(test)]
pub(crate) mod lowered;
#[cfg(test)]
mod monotone;
#[cfg(test)]
mod seams;
#[cfg(test)]
mod stated;
#[cfg(test)]
pub(crate) mod tables;
#[cfg(test)]
pub(crate) mod traced;
use super::*;
use crate::compiler::tables::partition::HlodNode;
use crate::dag::DagStrategy;
use crate::dag::{build_dag, DagAttributes};
use crate::hlod::flatten::merge::{Classes, Taken};
use crate::hlod::flatten::Library;
use crate::simplify::SolveRules;
use trillion3d_math::matrix::translation;

const TILE: f64 = 1000.0;
const SIDE: usize = 4;

/// The box of a test chain's cells: no face bounds it, a merged actor's DAG holding the border a
/// cut made of its mesh on its pieces' boxes and its own alone (`dag::cut_border`), unless a test
/// lays its cells on a grid (`seams.rs`).
const UNBOUNDED: crate::compiler::tables::partition::Box6 = [
    f64::NEG_INFINITY,
    f64::NEG_INFINITY,
    f64::NEG_INFINITY,
    f64::INFINITY,
    f64::INFINITY,
    f64::INFINITY,
];

/// The simple form's chain of `levels`; `dags` gives each merged level's mesh a cluster DAG
/// (`clusterDag`), which the simple form asks for none of.
fn simple(levels: usize, dags: bool) -> crate::Hlod {
    let mut hlod =
        crate::Hlod::read(Some(&json!({ "levels": levels }))).expect("the simple form reads");
    for layer in &mut hlod.layers {
        layer.cluster_dag |= dags && layer.builder == crate::HlodBuilder::Merge;
    }
    hlod
}

/// A chain of three merged levels over HLOD 0, level `n` of the layer `layer(n)` names, each
/// under the next, the last not spatially loaded.
pub(super) fn merged_levels(layer: impl Fn(usize) -> Value) -> crate::Hlod {
    let merged = |level: usize| {
        let mut layer = layer(level);
        match level {
            3 => layer["spatiallyLoaded"] = json!(false),
            _ => layer["parent"] = json!(format!("hlod{}", level + 1)),
        }
        layer
    };
    let chain = json!({
        "layers": [{"name": "hlod0", "builder": "instanced", "parent": "hlod1"},
            merged(1), merged(2), merged(3)],
        "default": "hlod0"
    });
    crate::Hlod::read(Some(&chain)).expect("the chain reads")
}

/// `layer`, named `top`, read in a chain where it stands above an instanced HLOD 0 layer (`hlod0`,
/// the default): the layer as a compile reads it, or the chain's refusal.
pub(crate) fn top_layer(layer: Value) -> std::result::Result<crate::HlodLayer, String> {
    let chain = json!({
        "layers": [{"name": "hlod0", "builder": "instanced", "parent": "top"}, layer],
        "default": "hlod0"
    });
    crate::Hlod::read(Some(&chain)).map(|hlod| {
        let found = hlod.layers.into_iter().find(|l| l.name == "top");
        found.expect("the layer")
    })
}

/// A plate of `n` × `n` quads, `size` metres across, bumped, standing when `upright`.
pub(super) fn plate(n: usize, size: f32, upright: bool) -> (Vec<f32>, Vec<u32>) {
    // Lying, the tile of the geometry's tests from the origin; standing, its heights along z.
    let (mut positions, indices) = trillion3d_geometry::testing::tile(n, size, 0.0);
    if upright {
        positions
            .as_chunks_mut::<3>()
            .0
            .iter_mut()
            .for_each(|p| p.swap(1, 2));
    }
    (positions, indices)
}

/// The source cover of the primitive DAG of `mesh`.
pub(crate) fn cover((positions, indices): (Vec<f32>, Vec<u32>)) -> SourceCover {
    let strategy = DagStrategy::QemEndpoints;
    let attributes = DagAttributes::default();
    let built = build_dag(&positions, attributes, &indices, strategy, &|| Ok(())).expect("dag");
    let dag = (&built.clusters[..], &built.groups[..]);
    SourceCover::of(dag, (&positions, &[]), None).expect("cover")
}

pub(crate) fn covers() -> [SourceCover; 2] {
    [cover(plate(16, 12.0, false)), cover(plate(8, 4.0, true))]
}

/// The source cover of the primitive DAG of `mesh` with the LODs a merged layer takes of it: its
/// cut at a quarter of the view, the default `lodScreenSize`, and its fallback.
fn merged_cover(mesh: (Vec<f32>, Vec<u32>)) -> SourceCover {
    merged_cover_carrying(mesh, &[])
}

/// `merged_cover`, the mesh carrying the attributes `carried`.
pub(super) fn merged_cover_carrying(
    (positions, indices): (Vec<f32>, Vec<u32>),
    carried: &[&trillion3d_page_codec::encode::Attribute],
) -> SourceCover {
    let taken = Taken {
        calculate: Some(0.25),
        lowest: true,
    };
    grown_cover(
        (&positions[..], &indices[..]),
        carried,
        Some((taken, SolveRules::default())),
    )
}

/// The source cover of the primitive DAG of the mesh `positions`, `indices` carrying the
/// attributes `carried`, on the arrays its DAG grew, with the LODs `merged` takes (`SourceCover::of`).
pub(super) fn grown_cover(
    (positions, indices): (&[f32], &[u32]),
    carried: &[&trillion3d_page_codec::encode::Attribute],
    merged: Option<(Taken, SolveRules)>,
) -> SourceCover {
    let attributes = DagAttributes { carried };
    let strategy = DagStrategy::QemEndpoints;
    let built = build_dag(positions, attributes, indices, strategy, &|| Ok(())).expect("dag");
    let (dag, grown) = ((&built.clusters[..], &built.groups[..]), built.grown);
    let (pos, carried) = crate::dag::Grown::arrays(&grown, positions, attributes);
    SourceCover::of(dag, (pos, &carried), merged).expect("cover")
}

/// `covers`, each with the LODs a merged layer takes of it (`merged_cover`).
pub(crate) fn merged_covers() -> [SourceCover; 2] {
    [
        merged_cover(plate(16, 12.0, false)),
        merged_cover(plate(8, 4.0, true)),
    ]
}

/// A world of `tiles` × `tiles` tiles, one cell each: every object places both covers.
pub(crate) fn world(covers: &[SourceCover; 2], tiles: usize) -> Vec<Instance<'_>> {
    let mut instances = Vec::new();
    for cell in 0..tiles * tiles {
        let corner = [(cell % tiles) as f64 * TILE, (cell / tiles) as f64 * TILE];
        for object in 0..SIDE * SIDE {
            let step = TILE / SIDE as f64;
            let at = [(object % SIDE) as f64 * step, (object / SIDE) as f64 * step];
            let matrix = translation([corner[0] + at[0], 0.0, corner[1] + at[1]]);
            for (primitive, cover) in covers.iter().enumerate() {
                let material = Some(primitive as u64);
                instances.push(Instance {
                    hlod: cell,
                    material,
                    matrix,
                    cover,
                    instanced: false,
                    node: cell * SIDE * SIDE + object,
                    mesh: 0,
                    track: None,
                    follow: None,
                    fallback: None,
                });
            }
        }
    }
    instances
}

/// The chain over `cells` HLOD 0 cells: one HLOD 1 cell over them all, one HLOD 2 cell over it.
pub(crate) fn tree(cells: usize) -> Vec<HlodNode> {
    // Each level a cell of the grid of the chain's layer of that rank, its actor built by the next
    // (`fixtures::hlod_chain`), first drawn at its grid's range.
    let node = |parent, level: usize| HlodNode {
        parent,
        level,
        grid: level + 1,
        rung: 0,
        actor: Some(level + 1),
        actor_level: level + 1,
        warmup: true,
        shown: [0.0, 0.0, 0.0, 1.0, 1.0, 1.0],
        seen_from: DEFAULT_HLOD_LOADING_RANGE * 2f64.powi(level as i32),
        content: [0.0, 0.0, 0.0, 1.0, 1.0, 1.0],
        cell: UNBOUNDED,
    };
    let mut tree: Vec<HlodNode> = (0..cells).map(|_| node(Some(cells), 0)).collect();
    tree.push(node(Some(cells + 1), 1));
    tree.push(node(None, 2));
    tree
}

/// Builds a world of `instances`' materials, their atlases cooked under a scratch cache.
pub(crate) fn built<T>(instances: &[Instance], run: impl FnOnce(&builds::Builder) -> T) -> T {
    built_with(instances, crate::tests::fixtures::hlod_chain(), run)
}

/// `built` under the HLOD `hlod`.
pub(crate) fn built_with<T>(
    instances: &[Instance],
    hlod: crate::Hlod,
    run: impl FnOnce(&builds::Builder) -> T,
) -> T {
    let cache = crate::tests::directories::scratch("world-roots", "atlas");
    let o = crate::tests::fixtures::options_at(&cache);
    let materials: BTreeSet<Option<u64>> = instances.iter().map(|i| i.material).collect();
    let source = (&json!({}), &[][..], Path::new("."));
    let library = Library::new(source, &materials, (&o, 0)).expect("the library");
    let classes = crate::hlod::flatten::merge::classes(source.0, &materials, (&[], &[]));
    run(&builder((&library, &classes), (&o, &hlod), None))
}

/// Nothing stops a test world's build.
fn unstopped() -> Result<()> {
    Ok(())
}

/// Nothing is told of a test world's build.
fn untold(_: Value) {}

/// The builder of a test world over `library` and its `classes`, under `o` and `hlod`, no material
/// a sky's, each job it makes kept in `cells` where a store is given.
pub(crate) fn builder<'a>(
    (library, classes): (&'a Library, &'a Classes),
    (o, hlod): (&'a Options, &'a crate::Hlod),
    cells: Option<&'a builds::CellStore<'a>>,
) -> builds::Builder<'a> {
    builds::Builder {
        checkpoint: &unstopped,
        progress: &untold,
        library,
        classes,
        kept_classes: classes,
        sky: &[],
        o,
        hlod,
        room: o.ram_budget_bytes(),
        cells,
    }
}

/// The jobs of `instances` over `tree` as `builder` makes them, the cache it keeps them in looked
/// up (`builds::Prepared`).
pub(crate) fn prepared(
    instances: &[Instance],
    tree: &[HlodNode],
    builder: &builds::Builder,
) -> builds::Prepared {
    builds::Prepared::of(instances, tree, builder.hlod, builder.cells)
}

/// The world of `instances` over `tree` cooked by `builder` (`cook`).
pub(crate) fn cooked_by(
    instances: &[Instance],
    tree: &[HlodNode],
    builder: &builds::Builder,
) -> Result<(Cooked, Vec<builds::Actor>)> {
    let objects = ChainObjects::of(instances, tree.len(), &[]);
    let jobs = prepared(instances, tree, builder);
    cook(instances, (tree, &objects), (builder, &[]), jobs)
}

pub(crate) fn cooked(instances: &[Instance], cells: usize) -> Result<Cooked> {
    let chain = tree(cells);
    built(instances, |builder| cooked_by(instances, &chain, builder)).map(|(cooked, _)| cooked)
}
