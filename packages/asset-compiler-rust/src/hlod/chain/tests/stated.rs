//! A world stated by hand, no mesh built nor simplified: what its records hold is this file's alone,
//! the same on every machine and whatever the builders become. Six HLOD cells: two of clusters —
//! one a DAG of three levels in several streaming pages, one of two actors with rows —, one of rows
//! alone, one of objects alone, one of a single cluster, and a top. Cooked, its bytes are the
//! fixture both sides of the format are held to (`tests/fixtures/world-roots`): the runtime's reader
//! decodes the same files (`sdk-core/src/manifest/worldRootsHead.test.ts`).
//! Its `v40` is the same world as version 40's writer laid it, kept as it was: the reader holds the
//! two to each other, cell for cell.
use super::*;
use crate::dag::{DagCluster, DagGroup};
use crate::hlod::chain::builds::ActorRow;
use crate::hlod::chain::merge::WorldDag;
use trillion3d_page_codec::facts::PageFacts;

/// One actor stated: its cell, where it lies along x, and its clusters a level, the coarsest last —
/// each level but the last in groups of four clusters, each making two of the next.
struct Stated {
    cell: usize,
    x: f32,
    levels: &'static [usize],
}

/// `ACTORS`, in the order of their cells.
const ACTORS: [Stated; 5] = [
    Stated {
        cell: 0,
        x: 0.0,
        levels: &[32, 16, 8],
    },
    Stated {
        cell: 1,
        x: 100.0,
        levels: &[5],
    },
    Stated {
        cell: 1,
        x: 104.0,
        levels: &[4],
    },
    Stated {
        cell: 4,
        x: 60.0,
        levels: &[1],
    },
    Stated {
        cell: 5,
        x: 80.0,
        levels: &[4, 2],
    },
];

/// A cluster of `level` with one triangle of its own in the actor's arrays.
fn cluster(slot: usize, level: usize, ball: [f64; 4]) -> DagCluster {
    let first = 3 * slot as u32;
    DagCluster {
        indices: vec![first, first + 1, first + 2],
        level,
        lod_error: level as f64 * 0.5,
        parent_error: f64::INFINITY,
        sphere: ball,
        whole_box: None,
        parent_sphere: ball,
        source_rank: slot as u32,
        group: None,
        source: None,
    }
}

/// The DAG of an actor stated by `levels`, its positions from `x`.
fn actor(x: f32, levels: &[usize]) -> ((Vec<DagCluster>, Vec<DagGroup>), Vec<f32>) {
    let ball = [f64::from(x) + 16.0, 1.0, 1.0, 40.0];
    let (mut clusters, mut groups, mut first) = (Vec::new(), Vec::new(), 0);
    for (level, &count) in levels.iter().enumerate() {
        for _ in 0..count {
            clusters.push(cluster(clusters.len(), level, ball));
        }
        if level + 1 < levels.len() {
            for own in 0..count / 4 {
                let outputs = first + count + 2 * own;
                groups.push(DagGroup {
                    level,
                    error: (level + 1) as f64 * 0.5,
                    sphere: ball,
                    children: (first + 4 * own..first + 4 * own + 4).collect(),
                    outputs: vec![outputs, outputs + 1],
                });
            }
        }
        first += count;
    }
    for (rank, group) in groups.iter().enumerate() {
        for &child in &group.children {
            clusters[child].group = Some(rank);
            clusters[child].parent_error = group.error;
        }
        for &output in &group.outputs {
            clusters[output].source = Some(rank);
        }
    }
    let positions = (0..clusters.len())
        .flat_map(|slot| {
            let at = x + slot as f32 * 0.5;
            [at, 0.0, 0.0, at + 0.25, 1.0, 0.0, at, 0.0, 2.0]
        })
        .collect();
    ((clusters, groups), positions)
}

/// The page of world cluster `slot`: bytes of no codec, laid as they are, and facts of its own.
fn page(slot: usize) -> PageFacts {
    PageFacts {
        bytes: vec![slot as u8; 20 + slot % 7],
        resident_bytes: 3000 + 4 * (slot % 5),
        vertex_count: 3,
        index_count: 3,
        flags: (slot % 2) as u32,
        decoded_bytes: 100 + slot,
        triangles: 1,
    }
}

/// The chain's six cells: each its parent, level, grid and layer, and where it lies along x.
fn stated_tree() -> Vec<HlodNode> {
    let node = |(parent, level): (Option<usize>, usize), actor, (from, to): (f64, f64)| HlodNode {
        parent,
        level,
        grid: level + 1,
        rung: level as u32,
        actor,
        actor_level: level + 1,
        warmup: actor == Some(1),
        shown: [from, 0.0, 0.0, to, 1.0, 2.0],
        seen_from: 512.0 * (1 << level) as f64,
        content: [from + 0.5, 0.0, 0.0, to - 0.5, 1.0, 2.0],
        cell: UNBOUNDED,
    };
    vec![
        node((Some(4), 0), Some(1), (0.0, 32.0)),
        node((Some(4), 0), Some(1), (96.0, 112.0)),
        node((Some(5), 0), Some(1), (120.0, 130.0)),
        node((Some(5), 0), None, (140.0, 150.0)),
        node((Some(5), 1), Some(2), (0.0, 112.0)),
        node((None, 2), Some(3), (0.0, 150.0)),
    ]
}

/// Each cell's rows: two beside the actors of cell 1, three alone in cell 2 — one playing a track,
/// one moving under a node.
fn stated_rows() -> Vec<Vec<ActorRow>> {
    let row = |mesh, x| ActorRow {
        mesh,
        matrix: translation([x, 0.0, 0.0]),
        track: None,
        parent: None,
        source: false,
    };
    let mut rows = vec![Vec::new(); 6];
    rows[1] = vec![row(3, 100.0), row(4, 101.0)];
    let (mut plays, mut moves) = (row(5, 120.0), row(6, 1.0));
    plays.track = Some(7);
    (moves.parent, moves.source) = (Some(9), true);
    rows[2] = vec![row(3, 125.0), plays, moves];
    rows
}

/// The objects of the four HLOD 0 cells and the two world actors that poured them.
fn stated_objects() -> ChainObjects {
    ChainObjects {
        nodes: vec![vec![0, 2], vec![1, 5, 6], vec![3], vec![4], vec![], vec![]],
        actors: vec![vec![0], vec![0, 1], vec![1], vec![], vec![], vec![]],
        ids: vec!["west".into(), "l'été".into()],
    }
}

/// The world of `ACTORS`, spliced and its pages stated.
fn stated_world() -> WorldDag {
    let mut world = WorldDag::default();
    for stated in &ACTORS {
        let (dag, positions) = actor(stated.x, stated.levels);
        world.splice(
            dag,
            (&positions, &[]),
            (Vec::new(), stated.cell),
            Vec::new(),
        );
    }
    world.decoded = world.positions.clone();
    world.pages = (0..world.clusters.len()).map(page).collect();
    world
}

/// What the world is written from.
pub(super) struct Parts {
    pub world: WorldDag,
    pub tree: Vec<HlodNode>,
    pub objects: ChainObjects,
}

/// The stated chain's parts, its world put in its culling order, as `cook` hands them to be written.
pub(super) fn parts() -> Result<Parts> {
    let mut parts = Parts {
        world: stated_world(),
        tree: stated_tree(),
        objects: stated_objects(),
    };
    let hlod = crate::tests::fixtures::hlod_chain();
    parts.world.in_culling_order((&parts.tree, &hlod))?;
    Ok(parts)
}

/// The world cooked as `cook` ends, its parts `edit`ed before it is written.
pub(super) fn edited(edit: impl FnOnce(&mut Parts)) -> Result<Cooked> {
    let mut parts = parts()?;
    edit(&mut parts);
    let written = (&parts.tree[..], &stated_rows()[..], &parts.objects);
    let hlod = crate::tests::fixtures::hlod_chain();
    bundles::pack_world(&mut parts.world, written, &hlod)
}

pub(super) fn stated() -> Cooked {
    edited(|_| ()).expect("the world is written")
}

/// The fixture's folder, shared with the runtime's reader.
fn folder(version: u32) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/world-roots")
        .join(format!("v{version}"))
}

#[test]
#[ignore = "writes into tests/fixtures/world-roots/; rerun by hand, and its diff is re-read"]
fn regenerate_the_world_roots_fixture() {
    let (cooked, folder) = (stated(), folder(WORLD_ROOTS_VERSION));
    fs::create_dir_all(&folder).expect("the folder");
    for (file, bytes) in [
        (WORLD_ROOTS_BIN, &cooked.payload),
        (WORLD_ROOTS_FILE, &cooked.table),
    ] {
        fs::write(folder.join(file), bytes).expect(file);
    }
}

/// The stated world is the bytes the runtime's reader is proved on, whatever the pool's threads.
#[test]
fn the_stated_world_is_the_fixture_the_reader_reads() {
    let folder = folder(WORLD_ROOTS_VERSION);
    for threads in [1, 4] {
        let pool = rayon::ThreadPoolBuilder::new().num_threads(threads).build();
        let cooked = pool.expect("a pool").install(stated);
        for (file, bytes) in [
            (WORLD_ROOTS_BIN, &cooked.payload),
            (WORLD_ROOTS_FILE, &cooked.table),
        ] {
            let read = fs::read(folder.join(file)).expect(file);
            assert!(&read == bytes, "{file} on {threads} threads");
        }
    }
}
