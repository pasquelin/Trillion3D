//! A skinned primitive's joints' balls hold every vertex its pages decode, as the GPU skins it:
//! each vertex of every page, at the position it decodes to, lies in the ball of every joint that
//! moves it (`drawn_balls`) — one a coarser level's solve placed, one a coarse grid moved, one the
//! skinned weld kept —, where the balls of the source's rest positions miss some; and one the blend
//! leaves where it lies, in the box of such vertices.
use crate::compiler::pages::record::encode_page;
use crate::compiler::primitive::climb::Assembly;
use crate::compiler::primitive::dag::{build_dag_primitive, DagInputs};
use crate::compiler::primitive::MeshShaping;
use crate::dag::{InputRules, SkinnedWeld};
use crate::support::perf::JobPhases;
use crate::tests::fixtures::grid_indices;
use std::sync::Mutex;
use trillion3d_geometry::testing::outside_balls;
use trillion3d_page_codec::bits::grid::{PageGrid, Precision};
use trillion3d_page_codec::cut::reach::{joint_balls, Balls};
use trillion3d_page_codec::encode::deformation::Deformation;
use trillion3d_page_codec::encode::Attribute;

/// The side of the fixtures' grid, in vertices, and the step between two, in metres.
const SIDE: usize = 24;
const STEP: f32 = 0.1;
/// A grid of cells 2^-6 cm: every vertex of the fixtures keeps a cell of its own.
const FINE: i32 = 6;
/// A grid of cells 4 cm, coarser than the vertices' half step: each lands up to 2 cm off.
const COARSE: i32 = -2;

/// A bowl of `SIDE`² vertices `STEP` apart, curved everywhere, so that a solve places the
/// vertices it keeps off the edges it collapses; and its triangles.
fn bowl() -> (Vec<f32>, Vec<u32>) {
    let middle = (SIDE - 1) as f32 * STEP * 0.5;
    let mut positions = Vec::with_capacity(SIDE * SIDE * 3);
    for z in 0..SIDE {
        for x in 0..SIDE {
            let (px, pz) = (x as f32 * STEP - middle, z as f32 * STEP - middle);
            positions.extend([px, 0.5 * (px * px + pz * pz), pz]);
        }
    }
    let triangles = grid_indices(SIDE - 1, SIDE - 1, |x, z| (z * SIDE + x) as u32);
    (positions, triangles)
}

/// A skin of `vertices` vertices, each moved by one joint, `joint` of it, at full weight: a joint
/// that moves one vertex has that point for its rest ball, so any vertex drawn off it shows.
fn one_joint_each(vertices: usize, joint: impl Fn(usize) -> u32) -> Deformation {
    let joints = (0..vertices).flat_map(|v| [joint(v), 0, 0, 0]);
    let weights = (0..vertices).flat_map(|_| [1.0, 0.0, 0.0, 0.0]);
    Deformation {
        skin: Some((joints.collect(), weights.collect())),
        influences: 4,
        targets: Vec::new(),
        soft_source: None,
    }
}

/// `d`, vertex `v` weighing its first joint `weight(v)` where that names a weight.
fn reweighed(mut d: Deformation, weight: impl Fn(usize) -> Option<f32>) -> Deformation {
    let (_, weights) = d.skin.as_mut().expect("a skin");
    for (v, row) in weights.chunks_mut(4).enumerate() {
        row[0] = weight(v).unwrap_or(row[0]);
    }
    d
}

/// What the build of a skinned primitive gives: its pages' bytes, each page's level, and its
/// joints' balls.
struct Paged {
    pages: Vec<Vec<u8>>,
    levels: Vec<u64>,
    balls: Balls,
}

/// How a fixture is built: its coarser levels or its finest alone, its grid's position precision,
/// how its source is read, and on how many threads.
type How = (bool, i32, InputRules, usize);

/// The primitive `positions` and `triangles`, skinned by `deformation`, built as `how` says
/// through the compiler's own DAG and encoder (`build_dag_primitive`, `encode_page`).
fn build(
    name: &str,
    (positions, triangles): (&[f32], &[u32]),
    deformation: &Deformation,
    (levels, precision, input, threads): How,
) -> Paged {
    let root = crate::tests::directories::scratch("joint-balls", name);
    let mut o = crate::tests::fixtures::options_in(&root);
    o.simplification = "qem-endpoints".into();
    let bones = crate::dag::attributes::bones(deformation);
    let carried: Vec<&Attribute> = bones.iter().collect();
    let pages = Mutex::new(Vec::new());
    let encode = |slice: &[u32], pos: &[f32], carried: &[&_], origin: &[u32], grid| {
        let page = encode_page(slice, (pos, carried), (deformation, origin), grid);
        if let Ok((_, bytes)) = &page {
            pages.lock().expect("pages").push(bytes.clone());
        }
        page
    };
    let inputs = DagInputs {
        deformation,
        taken: None,
        shaping: MeshShaping {
            input,
            ..MeshShaping::default()
        },
        root_pages: 1,
        precision: Precision {
            position: Some(precision),
            ..Precision::default()
        },
        scale: None,
        exact: !levels,
        collides: false,
        traced: Default::default(),
    };
    let pool = JobPhases::default().pool(threads).expect("pool");
    let arrays = (positions, &carried[..], triangles);
    let built =
        pool.install(|| build_dag_primitive(&o, arrays, inputs, Assembly::default(), &encode));
    std::fs::remove_dir_all(&root).ok();
    let built = built.expect("built");
    let levels = (built.pages.iter())
        .map(|page| page["level"].as_u64().expect("a level"))
        .collect();
    Paged {
        pages: pages.into_inner().expect("pages"),
        levels,
        balls: built.balls,
    }
}

/// How many times a vertex of `pages` lies outside where `balls` say the blend may put it: the
/// ball of a joint that moves it, the box of those it leaves where they lie (`outside_balls`).
fn outside(pages: &[Vec<u8>], balls: &Balls) -> usize {
    outside_balls(pages.iter().map(|page| &page[..]), balls)
}

/// The balls the compiler gave before it measured what the pages decode: over the source's rest
/// positions, each vertex by its own row.
fn source_balls(positions: &[f32], d: &Deformation) -> Balls {
    let (joints, weights) = d.skin.as_ref().expect("a skin");
    let vertices = 0..(positions.len() / 3) as u32;
    let rows = (&joints[..], &weights[..], d.influences);
    joint_balls(positions, vertices, |v| v as usize, rows)
}

/// Every float of `balls`, as bits.
fn bits(balls: &[[f64; 4]]) -> Vec<u64> {
    balls.iter().flatten().map(|x| x.to_bits()).collect()
}

// Behaviour: a vertex a coarser level's solve placed takes a source vertex's bones and lies off it.
// Every joint's ball holds every vertex the pages decode, at every level, the same to the bit on
// one thread and on eight; the source's rest positions — on the grid, so the finest level decodes
// them as they are — give balls a placed vertex lies outside.
#[test]
fn a_solved_vertex_of_a_coarser_level_lies_in_the_balls_of_its_joints() {
    let (positions, triangles) = bowl();
    let positions = PageGrid::at(FINE).decoded(&positions);
    let deformation = one_joint_each(SIDE * SIDE, |v| v as u32);
    let mesh = (&positions[..], &triangles[..]);
    let how = |threads| (true, FINE, InputRules::default(), threads);
    let paged = build("solved", mesh, &deformation, how(8));
    let coarser = paged.levels.iter().any(|&level| level > 0);
    assert!(coarser, "a coarser level");
    let missed = outside(&paged.pages, &source_balls(&positions, &deformation));
    assert!(missed > 0, "a placed vertex off its source's ball");
    assert_eq!(outside(&paged.pages, &paged.balls), 0);
    let serial = build("serial", mesh, &deformation, how(1));
    let (one, eight) = (bits(&serial.balls.joints), bits(&paged.balls.joints));
    assert_eq!(one, eight, "one thread and eight");
}

// Behaviour: on a grid coarser than the mesh — cells of 4 cm, the vertices 10 cm apart — every
// vertex decodes up to 2 cm off its rest position, out of the ball the source gives its joint, and
// lies in the ball measured where its page decodes it.
#[test]
fn a_coarse_grid_keeps_every_decoded_vertex_in_the_balls_of_its_joints() {
    let (positions, triangles) = bowl();
    let deformation = one_joint_each(SIDE * SIDE, |v| v as u32);
    let mesh = (&positions[..], &triangles[..]);
    let how = (false, COARSE, InputRules::default(), 8);
    let paged = build("coarse", mesh, &deformation, how);
    let missed = outside(&paged.pages, &source_balls(&positions, &deformation));
    assert!(missed > 0, "a vertex the grid moved off its ball");
    assert_eq!(outside(&paged.pages, &paged.balls), 0);
}

// Behaviour: the skinned weld points a corner at the vertex of the same bones laid before it within
// its tolerance, 1 cm here. Column `SEAM` is laid twice, the cells right of it naming copies 5 mm
// along x of the same joints: the pages draw the vertices on the left, at their own places; the
// joints' balls hold what the pages draw and never a copy welded away, which the source's
// positions grew them by.
#[test]
fn a_welded_corner_draws_its_vertex_in_the_balls_of_its_joints() {
    const SEAM: usize = 12;
    const GAP: f32 = 0.005;
    let (mut positions, _) = bowl();
    let count = SIDE * SIDE;
    let seam = |z: usize| z * SIDE + SEAM;
    for z in 0..SIDE {
        let at = seam(z) * 3;
        let [px, py, pz] = [positions[at], positions[at + 1], positions[at + 2]];
        positions.extend([px + GAP, py, pz]);
    }
    let positions = PageGrid::at(FINE).decoded(&positions);
    let mut triangles = grid_indices(SEAM, SIDE - 1, |x, z| (z * SIDE + x) as u32);
    let right = |x: usize, z: usize| match x {
        0 => (count + z) as u32,
        x => (seam(z) + x) as u32,
    };
    triangles.extend(grid_indices(SIDE - 1 - SEAM, SIDE - 1, right));
    let joint = |v: usize| match v.checked_sub(count) {
        Some(z) => seam(z) as u32,
        None => v as u32,
    };
    let deformation = one_joint_each(count + SIDE, joint);
    let input = InputRules {
        skinned_weld: SkinnedWeld {
            position: 0.01,
            ..SkinnedWeld::default()
        },
        ..InputRules::default()
    };
    let mesh = (&positions[..], &triangles[..]);
    let paged = build("weld", mesh, &deformation, (false, FINE, input, 8));
    assert_eq!(outside(&paged.pages, &paged.balls), 0);
    let source = source_balls(&positions, &deformation);
    for z in 0..SIDE {
        assert!(source.joints[seam(z)][3] > 0.0, "the source holds the copy");
        assert_eq!(
            paged.balls.joints[seam(z)][3],
            0.0,
            "the drawn vertex alone"
        );
    }
}

// Behaviour: the blend leaves a vertex whose weights total zero where it lies, and a GPU may leave
// one whose weights are subnormal, flushed to zero: the bowl's first row weighs nothing, its last
// a subnormal weight. On a grid of 4 cm cells, those vertices lie in no joint's ball, and each lies
// where its page decodes it in the box of such vertices; the rows face each other, so a box of
// either alone misses the other.
#[test]
fn a_vertex_no_weight_surely_moves_lies_in_the_still_box_where_it_decodes() {
    let (positions, triangles) = bowl();
    let row = |v: usize| match v / SIDE {
        0 => Some(0.0),
        z if z == SIDE - 1 => Some(f32::MIN_POSITIVE / 2.0),
        _ => None,
    };
    let deformation = reweighed(one_joint_each(SIDE * SIDE, |v| v as u32), row);
    let mesh = (&positions[..], &triangles[..]);
    let how = (false, COARSE, InputRules::default(), 8);
    let paged = build("still", mesh, &deformation, how);
    let joints = Balls {
        joints: paged.balls.joints.clone(),
        still: None,
    };
    assert!(outside(&paged.pages, &joints) > 0, "a vertex in no ball");
    assert_eq!(outside(&paged.pages, &paged.balls), 0);
}
