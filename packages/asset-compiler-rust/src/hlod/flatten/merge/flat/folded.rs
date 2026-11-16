//! The surfaces of a flattened merged mesh that its bake folded into a part seen through in front
//! of them, taken out of the mesh (`unfolded`).
//!
//! A translucent part the layer sees through (`seen_through`) is baked over what lies behind it:
//! each of its texels holds its own share of every channel and the rest of what the ray from it
//! inward along its normal meets (`bake::seen`, `gpu/tile.wgsl`'s `seen_behind`) — a glass curtain
//! wall, 0.6 of the pane over 0.4 of the dark core it wraps half a metre out. The texel is opaque:
//! the core's look is the wall's now, and no view of the mesh drawn whole sees the core's sides
//! behind it. Left in the mesh, they are still surface its cluster DAG simplifies (`clusterDag`),
//! each surface priced on its own: a coarser level holds each within its error, a pixel where it is
//! drawn, and a pixel a kilometre away spans more than the half metre between them — wherever a
//! solve moves the wall in or the core out, the core's own texels are nearest the eye, its colour,
//! roughness and metallic where the wall's composed ones stood, and a far glass tower turns dark, a
//! change no error of a distance counts. So the merged mesh carries no surface the bake folded: the
//! wall alone stands for both, at every level, and its DAG has fewer triangles to cut.
//!
//! A triangle is folded when every point of it a lattice samples is (`samples`, its middle
//! first): the first triangle the ray from the point along the triangle's own normal meets, either
//! face, belongs to a part seen through and is met from behind — the ray the bake casts inward from
//! that part's texel, turned back, exact for a surface facing the way the part does, as the core's
//! sides face their wall —; and, where the flattened material draws both faces, the first triangle
//! the ray along its back meets is met from behind too: its back looks into a closed surface, never
//! out. Any other triangle is kept: one whose ray leaves the mesh, meets an opaque surface first,
//! or meets a part seen through face on — a pane looking at it, the inner face of a pane modelled
//! as a box —, and one of no area. The core's top, which no wall covers, stays.
use crate::hlod::flatten::bake::tree::{soup, Tree};
use crate::hlod::flatten::Flat;
use rayon::prelude::*;
use trillion3d_math::vector::vec3::{cross, unit};
use trillion3d_math::vector::vecn::{distance2, dot, scale, sub};

/// The steps each side of a triangle is cut into for the lattice of points it is sampled at.
const STEPS: usize = 8;
/// How far each sample is drawn in towards its triangle's middle, in parts of the way: a point on
/// a side or a corner is its own triangle's, not a neighbour's.
const INSET: f64 = 1e-3;
/// Where a ray starts meeting triangles, in parts of its reach — twice the diagonal of the mesh's
/// box —: past the plane of the triangle it leaves, a millimetre over half a kilometre.
const NEAR: f64 = 1e-6;

/// The points a triangle is sampled at, barycentric: its middle, then the lattice of `STEPS` steps
/// a side, each point drawn in towards the middle by `INSET`.
fn samples() -> Vec<[f64; 3]> {
    let third = 1.0 / 3.0;
    let steps = STEPS as f64;
    let mut points = vec![[third; 3]];
    for i in 0..=STEPS {
        for j in 0..=STEPS - i {
            let at = [i, j, STEPS - i - j].map(|w| w as f64 / steps);
            points.push(at.map(|w| w + (third - w) * INSET));
        }
    }
    points
}

/// `flat` without the triangles its bake folded into a part seen through in front of them (the
/// module's rule): its pieces each a part of the merged mesh, covering every triangle in order,
/// `seen` per part whether the layer sees it through, `double_sided` whether the flattened material
/// draws both faces. A mesh with no part seen through, or with nothing folded, is returned as it
/// was (`without` otherwise).
pub(super) fn unfolded(flat: Flat, seen: &[bool], double_sided: bool) -> Flat {
    if !seen.contains(&true) {
        return flat;
    }
    let gone = folded(&flat, seen, double_sided);
    match gone.contains(&true) {
        true => without(flat, &gone),
        false => flat,
    }
}

/// Per triangle of `flat`, whether its bake folded it into a part seen through in front of it (the
/// module's rule), `seen` per piece, `double_sided` whether both faces are drawn.
fn folded(flat: &Flat, seen: &[bool], double_sided: bool) -> Vec<bool> {
    let count = flat.indices.len() / 3;
    let tree = Tree::from_soup(soup(&flat.positions, &flat.indices));
    let Some(root) = tree.nodes.first() else {
        return vec![false; count];
    };
    let reach = 2.0 * distance2(root.low.map(f64::from), root.high.map(f64::from)).sqrt();
    let mut slot_of = vec![0; count];
    for (slot, &rank) in tree.order.iter().enumerate() {
        slot_of[rank] = slot;
    }
    // Whether the triangle at a slot is of a part seen through, and its normal, of any length.
    let seen_at = |slot: usize| {
        let rank = tree.rank(slot);
        let piece = flat.pieces.partition_point(|&end| end as usize <= rank);
        seen.get(piece).copied().unwrap_or(false)
    };
    let facing = |slot: usize| {
        let [a, b, c] = tree.corners(slot);
        cross(sub(b, a), sub(c, a))
    };
    let samples = samples();
    (0..count)
        .into_par_iter()
        .map(|t| {
            let own = slot_of[t];
            let [a, b, c] = tree.corners(own);
            let Some(normal) = unit(cross(sub(b, a), sub(c, a))) else {
                return false;
            };
            // The slot of the first triangle the ray from `p` along `ray` meets, where it meets
            // that triangle from behind.
            let from_behind = |p: [f64; 3], ray: [f64; 3]| {
                let (_, slot) = tree.first_hit_beyond((p, ray), NEAR, Some(own))?;
                (dot(facing(slot), ray) > 0.0).then_some(slot)
            };
            let (ahead, back) = (scale(normal, reach), scale(normal, -reach));
            samples.iter().all(|&w| {
                let p = [0, 1, 2].map(|k| a[k] * w[0] + b[k] * w[1] + c[k] * w[2]);
                from_behind(p, ahead).is_some_and(seen_at)
                    && (!double_sided || from_behind(p, back).is_some())
            })
        })
        .collect()
}

/// `flat` without the triangles `gone` marks: every vertex no triangle left draws gone with them,
/// the others kept in their order with every value they carry; each piece ending where its last
/// triangle left does, one left with none ending nowhere.
fn without(flat: Flat, gone: &[bool]) -> Flat {
    let vertices = flat.positions.len() / 3;
    let triangles = flat.indices.as_chunks::<3>().0;
    let mut drawn = vec![false; vertices];
    for (corners, _) in triangles.iter().zip(gone).filter(|&(_, &out)| !out) {
        corners.iter().for_each(|&v| drawn[v as usize] = true);
    }
    // Each vertex drawn, its rank among those drawn.
    let mut rank = vec![u32::MAX; vertices];
    let mut next = 0;
    for v in (0..vertices).filter(|&v| drawn[v]) {
        rank[v] = next;
        next += 1;
    }
    // The values of the vertices drawn, `width` each; none where the mesh carries none.
    let kept = |values: &[f32], width: usize| -> Vec<f32> {
        match values.is_empty() {
            true => Vec::new(),
            false => (0..vertices)
                .filter(|&v| drawn[v])
                .flat_map(|v| values[v * width..(v + 1) * width].iter().copied())
                .collect(),
        }
    };
    let (mut indices, mut pieces) = (Vec::new(), Vec::new());
    let mut from = 0;
    for &end in &flat.pieces {
        for t in (from..end as usize).filter(|&t| !gone[t]) {
            indices.extend(triangles[t].map(|v| rank[v as usize]));
        }
        from = end as usize;
        let end = (indices.len() / 3) as u32;
        if end > pieces.last().copied().unwrap_or(0) {
            pieces.push(end);
        }
    }
    Flat {
        positions: kept(&flat.positions, 3),
        normals: kept(&flat.normals, 3),
        uvs: kept(&flat.uvs, 2),
        tangents: kept(&flat.tangents, 4),
        colours: kept(&flat.colours, 4),
        indices,
        pieces,
        deviation: flat.deviation,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use trillion3d_geometry::testing::boxes::{cuboid, Faced};

    /// The height of every box of these tests, metres, from the ground up.
    const HEIGHT: f32 = 4.0;

    /// A box `half` metres each way from the upright axis (`cuboid`), each face its own four
    /// corners facing out: its four sides, and its top and bottom where `capped`.
    fn sides(half: f32, capped: bool) -> (Vec<f32>, Vec<u32>) {
        let mut faced = Faced::default();
        cuboid([0.0, HEIGHT / 2.0, 0.0], [2.0 * half, HEIGHT, 2.0 * half], &mut faced);
        let (positions, _, indices) = faced;
        // The cuboid lays its faces across x, then y, then z: four corners and two triangles each.
        let mut mesh = (Vec::new(), Vec::new());
        for face in (0..6).filter(|&face| capped || face / 2 != 1) {
            let base = (mesh.0.len() / 3) as u32;
            mesh.0.extend_from_slice(&positions[face * 12..face * 12 + 12]);
            let corners = &indices[face * 6..face * 6 + 6];
            mesh.1.extend(corners.iter().map(|&v| v - face as u32 * 4 + base));
        }
        mesh
    }

    /// A square two metres across at height one, standing at `z`, facing `+z` or, `turned`, `-z`.
    fn pane(z: f32, turned: bool) -> (Vec<f32>, Vec<u32>) {
        let positions = [[-1.0, 0.0], [1.0, 0.0], [1.0, 2.0], [-1.0, 2.0]]
            .iter()
            .flat_map(|&[x, y]| [x, y, z])
            .collect();
        let indices = match turned {
            false => vec![0, 1, 2, 0, 2, 3],
            true => vec![0, 2, 1, 0, 3, 2],
        };
        (positions, indices)
    }

    /// The merged mesh of `parts`, one piece each, in order: every vertex carrying a normal and
    /// texture coordinates of its own rank, which the vertices kept must still carry.
    fn flat_of(parts: &[(Vec<f32>, Vec<u32>)]) -> Flat {
        let mut flat = Flat::default();
        for (positions, indices) in parts {
            let base = (flat.positions.len() / 3) as u32;
            flat.positions.extend_from_slice(positions);
            flat.indices.extend(indices.iter().map(|&v| v + base));
            flat.pieces.push((flat.indices.len() / 3) as u32);
        }
        let vertices = flat.positions.len() / 3;
        flat.normals = (0..vertices).flat_map(|v| [v as f32, 0.0, 1.0]).collect();
        flat.uvs = (0..vertices).flat_map(|v| [v as f32, 0.5]).collect();
        flat
    }

    /// Each triangle of `flat`, its corners' positions and texture coordinates, in order.
    fn corners(flat: &Flat) -> Vec<[[f32; 5]; 3]> {
        (flat.indices.as_chunks::<3>().0.iter())
            .map(|t| {
                t.map(|v| {
                    let (p, uv) = (&flat.positions[v as usize * 3..], &flat.uvs[v as usize * 2..]);
                    [p[0], p[1], p[2], uv[0], uv[1]]
                })
            })
            .collect()
    }

    /// Whether the triangle `corners` faces up or down.
    fn level(corners: &[[f32; 5]; 3]) -> bool {
        corners.iter().all(|c| c[1] == corners[0][1])
    }

    /// A tower: a curtain wall four metres each way from its axis, open at both ends, round a
    /// closed core half a metre inside it.
    fn tower() -> Flat {
        flat_of(&[sides(4.0, false), sides(3.5, true)])
    }

    // Behaviour: a curtain wall seen through, half a metre round a closed core, takes the core's
    // four sides out of the merged mesh — every point of them looks along its normal first at the
    // wall's back, whose texels hold them —, keeps the wall whole and the core's top and bottom,
    // which no wall covers, every vertex left carrying its own values and each piece ending where
    // its triangles left do; the same where the material draws both faces, the sides' backs looking
    // into the core. Mutant: the hit counted where it is met from its front instead of from behind
    // keeps the sides, and this fails.
    #[test]
    fn a_wall_seen_through_takes_out_the_sides_of_the_core_it_wraps_and_keeps_its_ends() {
        // The wall's eight triangles, then the core's twelve, its top and bottom among them.
        let kept: Vec<[[f32; 5]; 3]> = (corners(&tower()).into_iter().enumerate())
            .filter(|(t, triangle)| *t < 8 || level(triangle))
            .map(|(_, triangle)| triangle)
            .collect();
        assert_eq!(kept.len(), 12);
        for double_sided in [false, true] {
            let taken = unfolded(tower(), &[true, false], double_sided);
            assert_eq!(corners(&taken), kept, "double-sided {double_sided}");
            assert_eq!(taken.pieces, [8, 12], "double-sided {double_sided}");
            // No vertex no triangle draws: the wall's sixteen, the core's top's and bottom's eight.
            assert_eq!(taken.positions.len(), 24 * 3, "double-sided {double_sided}");
            assert_eq!(taken.normals.len(), taken.positions.len());
        }
    }

    // Behaviour: nothing is taken out where no part seen through stands before it, met from behind
    // first, the mesh coming back as it was: the core behind an opaque wall, a pane seen through
    // standing far off; a sheet behind a pane seen through that looks at it; a sheet behind a pane
    // seen through, its back drawn and open — while the same sheet, its back culled, goes, its
    // piece ending nowhere. Mutants: the part's being seen through not asked takes the core's
    // sides out behind the opaque wall; the meeting from behind not asked takes the sheet the pane
    // looks at out; the back not asked takes the double-sided sheet out; each fails this.
    #[test]
    fn an_opaque_wall_a_pane_looking_at_it_or_an_open_back_drawn_takes_nothing_out() {
        let walled = || flat_of(&[sides(4.0, false), sides(3.5, true), pane(10.0, false)]);
        let taken = unfolded(walled(), &[false, false, true], false);
        assert_eq!(corners(&taken), corners(&walled()));
        let faced = || flat_of(&[pane(4.0, true), pane(3.5, false)]);
        let taken = unfolded(faced(), &[true, false], false);
        assert_eq!(corners(&taken), corners(&faced()));
        let sheet = || flat_of(&[pane(4.0, false), pane(3.5, false)]);
        let open = corners(&sheet());
        assert_eq!(corners(&unfolded(sheet(), &[true, false], true)), open);
        let culled = unfolded(sheet(), &[true, false], false);
        assert_eq!(corners(&culled), open[..2]);
        assert_eq!(culled.pieces, [2]);
    }
}
