//! A glass tower merged: a curtain wall seen through, half a metre round a dark core — each of the
//! wall's texels holding the core behind it (`bake::seen`) —, every merged level's cluster DAG
//! drawing its upright surface on the wall alone, its finest cut and its coarsest alike: the core's
//! sides, which the bake folded into the wall, are no surface of the merged mesh
//! (`merge/flat/folded.rs`), so no coarser cut brings them before the wall.
use super::super::builds::world_dag;
use super::*;
use std::collections::BTreeMap;
use trillion3d_math::vector::vec3::{cross, point};
use trillion3d_math::vector::vecn::{length, sub};

/// The wall's half-side, the core's half a metre inside it, and the tower's height, metres.
const WALL: f32 = 4.0;
const CORE: f32 = 3.5;
const HEIGHT: f32 = 16.0;

/// A mesh: its positions and its triangles.
type Mesh = (Vec<f32>, Vec<u32>);

/// Appends to `mesh` a face from `corner`, `across` quads along `along` and `up` quads along
/// `rise`, on vertices of its own, facing `along × rise`.
fn face(
    mesh: &mut Mesh,
    corner: [f32; 3],
    (along, rise): ([f32; 3], [f32; 3]),
    (across, up): (usize, usize),
) {
    let (positions, indices) = mesh;
    let first = (positions.len() / 3) as u32;
    for j in 0..=up {
        for i in 0..=across {
            let (u, v) = (i as f32 / across as f32, j as f32 / up as f32);
            positions.extend((0..3).map(|k| corner[k] + along[k] * u + rise[k] * v));
        }
    }
    let row = across as u32 + 1;
    for j in 0..up as u32 {
        for i in 0..across as u32 {
            let at = first + j * row + i;
            indices.extend([at, at + 1, at + row + 1, at, at + row + 1, at + row]);
        }
    }
}

/// A box `half` metres each way from the tower's upright axis and `HEIGHT` high: its four sides
/// facing out, each `across` × `up` quads, and, `capped`, its top and bottom of one quad each — the
/// wall, open at both ends, or the core, closed.
fn tower_box(half: f32, (across, up): (usize, usize), capped: bool) -> Mesh {
    let (h, rise) = (half, [0.0, HEIGHT, 0.0]);
    let mut mesh = Mesh::default();
    // Each side from a corner along its width, the width crossed with the rise facing out.
    for (corner, along) in [
        ([-h, 0.0, h], [2.0 * h, 0.0, 0.0]),
        ([h, 0.0, -h], [-2.0 * h, 0.0, 0.0]),
        ([h, 0.0, h], [0.0, 0.0, -2.0 * h]),
        ([-h, 0.0, -h], [0.0, 0.0, 2.0 * h]),
    ] {
        face(&mut mesh, corner, (along, rise), (across, up));
    }
    if capped {
        let width = [2.0 * h, 0.0, 0.0];
        face(&mut mesh, [-h, HEIGHT, h], (width, [0.0, 0.0, -2.0 * h]), (1, 1));
        face(&mut mesh, [-h, 0.0, -h], (width, [0.0, 0.0, 2.0 * h]), (1, 1));
    }
    mesh
}

/// A glass tower's materials: its curtain wall — base colour (0.35, 0.45, 0.55), metallic 0.3,
/// roughness 0.06, transmission 0.4 — and its core — (0.08, 0.09, 0.10), roughness 0.6.
fn materials() -> Value {
    json!([
        {"pbrMetallicRoughness": {"baseColorFactor": [0.35, 0.45, 0.55, 1.0],
            "metallicFactor": 0.3, "roughnessFactor": 0.06},
         "extensions": {"KHR_materials_transmission": {"transmissionFactor": 0.4}}},
        {"pbrMetallicRoughness": {"baseColorFactor": [0.08, 0.09, 0.1, 1.0],
            "metallicFactor": 0.0, "roughnessFactor": 0.6}},
    ])
}

/// The tower's two objects, one node in HLOD 0 cell 0: the wall wearing material 0, the core 1.
fn tower(covers: &[SourceCover; 2]) -> Vec<Instance<'_>> {
    (covers.iter().enumerate())
        .map(|(material, cover)| Instance {
            hlod: 0,
            material: Some(material as u64),
            matrix: translation([0.0; 3]),
            cover,
            instanced: false,
            node: 0,
            mesh: 0,
            track: None,
            follow: None,
            fallback: None,
        })
        .collect()
}

// Behaviour: under the simple form, each of the three merged levels of a glass tower — a wall seen
// through, open at both ends, half a metre round a closed core, each face of a few quads so that
// its DAG climbs — draws, at every level of its cluster DAG, no upright triangle inside the wall,
// and the wall's four sides whole at its finest level and at its roots, the coarsest cut: the
// core's sides are no surface of the merged mesh, its top and bottom stay. Mutant: `merged_flat`
// keeping the mesh as `remapped` lays it (`unfolded` not called) leaves the core's sides at every
// level's finest cut, and this fails.
#[test]
fn a_glass_tower_merged_draws_its_upright_surface_on_its_wall_at_every_level_of_its_dag() {
    let covers = [
        merged_cover(tower_box(WALL, (4, 8), false)),
        merged_cover(tower_box(CORE, (4, 7), true)),
    ];
    let instances = tower(&covers);
    let dir = crate::tests::directories::scratch("hlod-skin", "tower");
    let library = crate::tests::graphs::library(&dir, (&[], materials()), &[]);
    let classes: Classes = [(Some(0), Some(0)), (Some(1), Some(1))].into();
    let o = crate::tests::fixtures::options(dir.clone(), dir.join("cache"));
    let hlod = crate::Hlod::read(Some(&json!({"levels": 4}))).expect("the simple form reads");
    let chain = tree(1);
    let builder = builder((&library, &classes), (&o, &hlod), None);
    let jobs = prepared(&instances, &chain, &builder);
    let (world, _, _, failures, _) =
        world_dag(&instances, &chain, &builder, jobs).expect("the world");
    assert!(failures.is_empty(), "{failures:?}");
    // Per actor, the upright area its finest level draws and its roots do.
    let mut upright: BTreeMap<usize, [f64; 2]> = BTreeMap::new();
    let inside = f64::from(WALL + CORE) / 2.0;
    for (slot, cluster) in world.clusters.iter().enumerate() {
        let (actor, level) = (world.actors[slot], cluster.level);
        for triangle in cluster.indices.as_chunks::<3>().0 {
            let [a, b, c] = triangle.map(|v| point(&world.positions, v));
            let normal = cross(sub(b, a), sub(c, a));
            let area = length(normal) / 2.0;
            // Facing up or down: the core's top or bottom.
            if area == 0.0 || normal[1].abs() > area {
                continue;
            }
            let middle = [0, 1, 2].map(|k| (a[k] + b[k] + c[k]) / 3.0);
            let out = middle[0].abs().max(middle[2].abs());
            assert!(out > inside, "actor {actor}, level {level}: upright at {middle:?}");
            let drawn = upright.entry(actor).or_default();
            if level == 0 {
                drawn[0] += area;
            }
            if cluster.is_root() {
                drawn[1] += area;
            }
        }
    }
    let sides = 4.0 * 2.0 * f64::from(WALL) * f64::from(HEIGHT);
    assert_eq!(upright.len(), 3, "{upright:?}");
    for (actor, drawn) in upright {
        let whole = drawn.iter().all(|&area| (area - sides).abs() < sides * 1e-3);
        assert!(whole, "actor {actor}: {drawn:?} of {sides} m²");
    }
    std::fs::remove_dir_all(&dir).expect("cleanup");
}
