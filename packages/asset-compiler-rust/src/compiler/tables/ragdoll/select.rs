//! The bones that make a part, and the vertices each part holds — Unreal's
//! `CreateFromSkeletalMeshInternal`: a bone too small joins its parent, from the leaves up; a bone
//! too small to join is passed over; a body of several roots is held by the bone above them all,
//! which keeps its own vertices; when no bone is large enough, the merge is tried again at 1 cm,
//! and when none is then either, the bones asked stay parts. Before it, a bone whose name says it
//! is no part of a ragdoll (a finger, a toe, the jaw, a clavicle, a helper), or that hangs below a
//! head, a hand or a foot named so (a visor, a prop), gives its vertices to the nearest bone above
//! that is a part and no neck — a clavicle under 3ds Max Biped's neck to the spine. After it, a
//! part named as its parent part is (a twist bone, a second neck bone) joins that part; of hands
//! or of feet of one side hanging side by side from one part (a foot and an ankle helper under a
//! calf), the one holding the most vertices stays and the others give theirs to that parent
//! part; an upper arm hangs from the nearest part above that is no neck. A bone the fit is asked
//! to make a part (`forced`, Unreal's editor adding a body to a bone, `MakeNewBody`) is one whatever
//! its name or its size, as long as it holds a vertex, its own or one of the bones that join it.
use super::names::{read, role_in, Kind, Named, Role};
use super::skinned::Bone;
use crate::compiler::args::RagdollSettings;
use trillion3d_math::vector::vecn::{length, mean};

/// One part of the ragdoll: its bone, its parent part — by its rank among the parts, always before
/// it —, the vertices it holds, in the model, and what its name says of it.
pub(super) struct Part {
    pub bone: usize,
    pub parent: Option<usize>,
    pub points: Vec<[f64; 3]>,
    /// Where it lies: the mean of its vertices, its bone's origin for none; read once.
    pub mean: [f64; 3],
    /// Whether the fit was asked to make it a part (`forced`).
    pub forced: bool,
    /// Its role by its name, in its place under its parent part.
    pub role: Role,
    /// Its side by its name, 0 for none named.
    pub side: i8,
}

/// The size Unreal gives a bone's vertices (`CalcBoneInfoLength`): the half diagonal of the box
/// around them in the bone's frame; 0 for none.
fn size(bone: &Bone, points: &[[f64; 3]]) -> f64 {
    let mut low = [f64::INFINITY; 3];
    let mut high = [f64::NEG_INFINITY; 3];
    for &p in points {
        let q = bone.local(p);
        for e in 0..3 {
            low[e] = low[e].min(q[e]);
            high[e] = high[e].max(q[e]);
        }
    }
    match points.is_empty() {
        true => 0.0,
        false => length::<f64, 3>(std::array::from_fn(|e| (high[e] - low[e]) / 2.0)),
    }
}

/// The nearest bone above bone `at` that `alive` holds.
fn up(bones: &[Bone], alive: &[bool], at: usize) -> Option<usize> {
    std::iter::successors(bones[at].parent, |&p| bones[p].parent).find(|&p| alive[p])
}

/// The nearest bone above bone `at` that `live` holds and `neck` leaves out, else the nearest held.
fn hung(bones: &[Bone], live: &[bool], at: usize, neck: impl Fn(usize) -> bool) -> Option<usize> {
    let mut above = std::iter::successors(bones[at].parent, |&p| bones[p].parent);
    above
        .find(|&p| live[p] && !neck(p))
        .or_else(|| up(bones, live, at))
}

/// Bone `from`'s vertices given to bone `to`.
fn give(pool: &mut [Vec<[f64; 3]>], from: usize, to: usize) {
    let moved = std::mem::take(&mut pool[from]);
    pool[to].extend(moved);
}

/// The points `points` hold: their mean, `origin` for none.
pub(super) fn mean_of(points: &[[f64; 3]], origin: [f64; 3]) -> [f64; 3] {
    match points.is_empty() {
        true => origin,
        false => mean(points.iter().copied()),
    }
}

/// The bones named as no part, or below a head, a hand or a foot named so, but those `forced`,
/// give their vertices to their nearest bone above that is a part and no neck, else to the
/// nearest that is a part.
fn fold(
    bones: &[Bone],
    (named, forced): (&[Named], &[bool]),
    pool: &mut [Vec<[f64; 3]>],
) -> Vec<bool> {
    let ends = |p: usize| matches!(named[p].kind, Kind::Part(role) if role.extremity());
    let mut below = vec![false; bones.len()];
    let mut alive = vec![false; bones.len()];
    for at in 0..bones.len() {
        below[at] = bones[at].parent.is_some_and(|p| below[p] || ends(p));
        alive[at] = forced[at] || (named[at].kind != Kind::Fold && !below[at]);
    }
    let neck = |p: usize| named[p].kind == Kind::Part(Role::Neck);
    for at in (0..bones.len()).filter(|&at| !alive[at]) {
        match hung(bones, &alive, at, neck) {
            Some(to) => give(pool, at, to),
            None => pool[at].clear(),
        }
    }
    alive
}

/// The bone size, in metres, the merge is tried again at when no bone is large enough to keep a
/// part: Unreal's retry at 1 cm (`CreateFromSkeletalMesh`).
const RETRY_BONE_SIZE: f64 = 0.01;

/// Unreal's merge, from the leaves up, at bone size `least`: the bones that keep a part, and the
/// bone each bone too small joins — its size, its joined children's added, under `least`, or
/// fewer than `minVertices` vertices, its own and theirs —, its nearest live bone above. Every
/// live bone with a vertex is kept under `bodyForAll`, none joined; a `forced` one with a vertex
/// is kept whatever its size, never joined.
fn merge(
    bones: &[Bone],
    (alive, forced): (&[bool], &[bool]),
    (pool, sizes): (&[Vec<[f64; 3]>], &[f64]),
    (s, least): (&RagdollSettings, f64),
) -> (Vec<bool>, Vec<Option<usize>>) {
    let n = bones.len();
    let (mut live, mut joins) = (alive.to_vec(), vec![None; n]);
    let mut counts: Vec<usize> = pool.iter().map(Vec::len).collect();
    let mut sizes = sizes.to_vec();
    for at in (0..n).rev().filter(|_| !s.body_for_all) {
        let few = counts[at] > 0 && counts[at] < s.min_vertices;
        let small = sizes[at] < least && sizes[at] >= s.min_weld_size;
        let joining = (small || few) && !forced[at];
        if let (true, true, Some(to)) = (live[at], joining, up(bones, &live, at)) {
            sizes[to] += sizes[at];
            counts[to] += counts[at];
            joins[at] = Some(to);
            live[at] = false;
        }
    }
    let keeps = |at: usize| s.body_for_all || forced[at] || sizes[at] > least;
    let kept = (0..n).map(|at| live[at] && counts[at] > 0 && keeps(at));
    (kept.collect(), joins)
}

/// The bone held as the one root when several kept bones have none kept above them: the lowest
/// bone above them all, as Unreal forces the root body (`ForcedRootBoneIndex`); none for a single
/// root. The bones are one skeleton (`skeleton.rs`): the bone is found, in two passes over them.
fn forced_root(bones: &[Bone], kept: &[bool]) -> Option<usize> {
    let n = bones.len();
    // Whether a kept bone lies above each bone, parents first.
    let mut held = vec![false; n];
    for at in 0..n {
        held[at] = bones[at].parent.is_some_and(|p| kept[p] || held[p]);
    }
    let roots: Vec<usize> = (0..n).filter(|&at| kept[at] && !held[at]).collect();
    if roots.len() < 2 {
        return None;
    }
    // How many roots lie at or below each bone, children first.
    let mut below = vec![0usize; n];
    for &root in &roots {
        below[root] = 1;
    }
    for at in (0..n).rev() {
        if let Some(p) = bones[at].parent {
            below[p] += below[at];
        }
    }
    let mut chain = std::iter::successors(Some(roots[0]), |&at| bones[at].parent);
    chain.find(|&at| below[at] == roots.len())
}

/// The parts of the ragdoll the bones `bones` make with `settings`, the bones of the nodes `forced`
/// made parts too, parents first, the root first of all: each with the vertices it holds — its
/// own, those of the bones that joined it, taken from the bones — and what its name says of it.
pub(super) fn select(bones: &mut [Bone], s: &RagdollSettings, forced: &[usize]) -> Vec<Part> {
    let named: Vec<Named> = bones.iter().map(|bone| read(&bone.name)).collect();
    let forced: Vec<bool> = (bones.iter()).map(|b| forced.contains(&b.node)).collect();
    // The vertices move from the bones into the parts, never copied.
    let mut pool: Vec<Vec<[f64; 3]>> = (bones.iter_mut())
        .map(|bone| std::mem::take(&mut bone.points))
        .collect();
    let bones = &*bones;
    let alive = fold(bones, (&named, &forced), &mut pool);
    // Each bone's size, read once for both tries of the merge.
    let sizes: Vec<f64> = (bones.iter().zip(&pool)).map(|(b, p)| size(b, p)).collect();
    let merged = |least| merge(bones, (&alive, &forced), (&pool, &sizes), (s, least));
    // The retry asks whether a bone is large enough: a forced one says nothing of that, and stays
    // a part when the retry finds none either.
    let found = |kept: &[bool]| (kept.iter().zip(&forced)).any(|(&k, &f)| k && !f);
    let first = merged(s.min_bone_size);
    let (mut kept, mut joins) = match found(&first.0) {
        true => first,
        false => merged(RETRY_BONE_SIZE),
    };
    // The forced root keeps its own vertices and those that joined it, as Unreal builds each body
    // from its bone's vertices: it joins no bone above.
    if let Some(root) = forced_root(bones, &kept) {
        kept[root] = true;
        joins[root] = None;
    }
    // Children before parents: a bone's vertices follow it into the bone it joined.
    for at in (0..bones.len()).rev() {
        if let Some(to) = joins[at] {
            give(&mut pool, at, to);
        }
    }
    // Each kept bone's role in its place; one named as its kept parent is, on its side, joins it.
    let mut roles = vec![Role::Other; bones.len()];
    for at in 0..bones.len() {
        if !kept[at] {
            continue;
        }
        let parent = up(bones, &kept, at);
        roles[at] = role_in(named[at], parent.map(|p| roles[p]));
        let same = |p: usize| (roles[at], named[at].side) == (roles[p], named[p].side);
        let joining = roles[at].single() && !s.body_for_all && !forced[at];
        if let Some(parent) = parent.filter(|&p| joining && same(p)) {
            give(&mut pool, at, parent);
            kept[at] = false;
        }
    }
    if !s.body_for_all {
        siblings(bones, &mut kept, &mut pool, (&roles, &named, &forced));
    }
    parts(bones, &kept, &mut pool, (&roles, &named, &forced))
}

/// Of kept hands, or feet, of one side hanging from one kept bone (a foot and its ankle helper),
/// the one holding the most vertices stays — the first by rank of those holding as many —, the
/// others but a forced one giving theirs to that bone; legs or arms side by side all stay.
fn siblings(
    bones: &[Bone],
    kept: &mut [bool],
    pool: &mut [Vec<[f64; 3]>],
    (roles, named, forced): (&[Role], &[Named], &[bool]),
) {
    let n = bones.len();
    for at in 0..n {
        let end = kept[at] && matches!(roles[at], Role::Hand | Role::Foot) && !forced[at];
        let Some(parent) = up(bones, kept, at).filter(|_| end) else {
            continue;
        };
        let rival = |o: usize| {
            o != at
                && kept[o]
                && (roles[o], named[o].side) == (roles[at], named[at].side)
                && up(bones, kept, o) == Some(parent)
                && (pool[o].len(), std::cmp::Reverse(o)) > (pool[at].len(), std::cmp::Reverse(at))
        };
        if (0..n).any(rival) {
            give(pool, at, parent);
            kept[at] = false;
        }
    }
}

/// The part bone `at` hangs from: the nearest kept bone above it; an upper arm's, the nearest that
/// is no neck nor head (3ds Max Biped hangs its clavicles from the neck).
fn holder(bones: &[Bone], kept: &[bool], roles: &[Role], at: usize) -> Option<usize> {
    let neck = |p: usize| matches!(roles[p], Role::Neck | Role::Head);
    match roles[at] {
        Role::UpperArm => hung(bones, kept, at, neck),
        _ => up(bones, kept, at),
    }
}

/// The kept bones as parts, in depth-first order from the root, children by rank.
fn parts(
    bones: &[Bone],
    kept: &[bool],
    pool: &mut [Vec<[f64; 3]>],
    (roles, named, forced): (&[Role], &[Named], &[bool]),
) -> Vec<Part> {
    let n = bones.len();
    let mut children = vec![Vec::new(); n];
    let mut roots = Vec::new();
    for at in (0..n).filter(|&at| kept[at]) {
        match holder(bones, kept, roles, at) {
            Some(parent) => children[parent].push(at),
            None => roots.push(at),
        }
    }
    let mut parts = Vec::new();
    let mut stack: Vec<(usize, Option<usize>)> = roots.iter().rev().map(|&r| (r, None)).collect();
    while let Some((at, parent)) = stack.pop() {
        let points = std::mem::take(&mut pool[at]);
        parts.push(Part {
            bone: at,
            parent,
            mean: mean_of(&points, bones[at].origin),
            points,
            forced: forced[at],
            role: roles[at],
            side: named[at].side,
        });
        let rank = parts.len() - 1;
        stack.extend(children[at].iter().rev().map(|&c| (c, Some(rank))));
    }
    parts
}

#[cfg(test)]
mod tests;
