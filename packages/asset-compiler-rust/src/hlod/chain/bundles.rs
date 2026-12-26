//! The world DAG in streaming pages (`compiler/pages/bundles.rs`), linked by
//! `compiler/pages/dependencies.rs`: nothing pinned — each actor is a cover of its own, assigned as
//! one resource, its root pages its HLOD cell's, held while its actor is loaded: an HLOD actor
//! streams with its own cell, so its pages come and go with that cell's range alone —, each page
//! needing its parents' up to its cell's root pages.
use super::cell_entry::with_heads;
use super::cell_index::with_index;
use super::cell_records::{cut, CellRecords};
use super::merge::WorldDag;
use super::records::invalid;
use super::*;
use crate::compiler::pages::bundles::{lay_bundles, root_page_count, Laying};
use crate::compiler::tables::partition::HlodNode;

/// How `world`'s pages are assigned and laid (`Laying`), handed to `with`: every slot of an actor
/// its HLOD cell's — the cell holds the actor's root pages —, each actor keeping the root pages its
/// layer's always-resident size asks, one at least (`HlodLayer::mesh_build`, `alwaysResidentKib`:
/// `DEFAULT_ALWAYS_RESIDENT_KIB` where it names none), `tree` the
/// partition's chain of HLOD cells, built by the layers of `options`. World pages are in world
/// space: their bands are in metres already. The one laying the assignment
/// (`WorldDag::in_culling_order`) and the layout (`pack_world`) read.
pub(super) fn with_world_laying<T>(
    world: &WorldDag,
    (tree, options): (&[HlodNode], &crate::Hlod),
    with: impl FnOnce(&Laying) -> T,
) -> T {
    // Each cell's actor's root pages, by the layer that builds it.
    let root_pages = |cell: Option<usize>| {
        let layer = cell.and_then(|cell| tree[cell].actor);
        layer.map_or(root_page_count(DEFAULT_ALWAYS_RESIDENT_KIB), |layer| {
            options.layers[layer].mesh_build.root_pages
        })
    };
    let held = |slot: usize| Some(world.hlod(slot));
    with(&Laying {
        positions: &world.positions,
        held: &held,
        root_pages: &root_pages,
        scale: 1.0,
    })
}

/// Lays `world`'s pages as they were assigned (`WorldDag::in_culling_order`, `lay_bundles`: every
/// page reaches its HLOD cell's root pages), and returns the binary — each cell's head, then its
/// finer pages, then the index of the cells (`cell_index.rs`) — with the table over it. A cell whose
/// actor could not be made holds no page: its actor stands for nothing; its head names the `objects`
/// it holds all the same.
pub(super) fn pack_world(
    world: &mut WorldDag,
    (tree, rows, objects): (&[HlodNode], &[Vec<super::builds::ActorRow>], &ChainObjects),
    options: &crate::Hlod,
) -> Result<Cooked> {
    if objects.nodes.len() != tree.len() {
        return Err(invalid("the objects of another chain"));
    }
    refusals::check_chain(tree)?;
    let assigned = (world.assigned.take()).expect("the world in its culling order");
    let world = &*world;
    // The world lies in its culling order already (`WorldDag::in_culling_order`): rank is slot.
    let pages: Vec<&[u8]> = (world.pages.iter())
        .map(|page| page.bytes.as_slice())
        .collect();
    let mut laid = with_world_laying(world, (tree, options), |laying| {
        lay_bundles((&world.clusters, &world.groups), &pages, (assigned, laying))
    })?;
    let mut payload = std::mem::take(&mut laid.payload);
    let owned = cut(world, &laid, tree.len())?;
    let rows: Vec<Vec<u8>> = (rows.iter())
        .map(|rows| super::builds::row_bytes(rows))
        .collect::<Result<_>>()?;
    let mut bundles = 0;
    let cells: Vec<CellRecords> = (owned.iter().zip(&rows).enumerate())
        .map(|(cell, (own, rows))| {
            let records = CellRecords {
                world,
                laid: &laid,
                cell,
                own,
                first_bundle: bundles,
                rows,
                objects: &objects.nodes[cell],
            };
            bundles += records.bundles();
            records
        })
        .collect();
    let entries = with_heads(&mut payload, tree, &cells)?;
    refusals::check_heads(&entries, &payload)?;
    let (table, payload_sha256) = with_index(&mut payload, (tree, &entries), objects)?;
    let roots = world.clusters.iter().filter(|c| c.is_root()).count();
    let report = json!({"version":WORLD_ROOTS_VERSION,"file":WORLD_ROOTS_FILE,
        "hlodCells":tree.iter().filter(|node| node.level == 0).count(),"chainCells":tree.len(),
        "builtCells":cells.iter().filter(|cell| cell.bundles() > 0).count(),
        "layers":world.cells.iter().map(|&cell| tree[cell].actor_level).max(),
        "pages":world.clusters.len(),"roots":roots,"bundles":bundles,
        "dependencyBound":laid.bound});
    Ok(Cooked {
        payload,
        payload_sha256,
        table,
        report,
        ray_tracing: None,
        graphs_left_out: BTreeMap::new(),
    })
}
