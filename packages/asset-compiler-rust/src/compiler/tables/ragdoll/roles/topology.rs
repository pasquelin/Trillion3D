//! The roles the tree of parts gives when the names give none: the pelvis is the part nearest the
//! root where three chains or more meet; of its chains the one reaching highest goes up, through
//! spine parts, to the chest, where it splits again, and on through the neck to the head, the
//! highest end; the two of the pelvis's other chains that reach down are the legs — thigh, calf,
//! foot —, the chest's two that reach farthest across are the arms — upper arm, lower arm, hand,
//! a first part more along the arm a clavicle (`other`). A tree with no such meeting is no body:
//! every part is `other`.
use super::super::names::Role;
use super::super::select::Part;
use super::super::skinned::Bone;
use super::UP;
use trillion3d_math::vector::vecn::{dot, sub};

/// The tree of parts, and where each part's bone stands.
struct Tree<'a> {
    bones: &'a [Bone],
    parts: &'a [Part],
    children: Vec<Vec<usize>>,
}

impl Tree<'_> {
    fn origin(&self, at: usize) -> [f64; 3] {
        self.bones[self.parts[at].bone].origin
    }

    /// Part `at` and every part under it.
    fn subtree(&self, at: usize) -> Vec<usize> {
        let mut all = vec![at];
        let mut next = 0;
        while next < all.len() {
            all.extend(self.children[all[next]].iter().copied());
            next += 1;
        }
        all
    }

    /// How high the subtree of `at` reaches, its lowest point, and how far across it reaches from
    /// part `from`'s up axis.
    fn reach(&self, at: usize, from: usize) -> (f64, f64, f64) {
        let axis = self.origin(from);
        self.subtree(at)
            .iter()
            .fold((f64::MIN, f64::MAX, 0.0), |(high, low, across), &k| {
                let p = self.origin(k);
                let off = sub(p, axis);
                let level = sub(off, UP.map(|u| u * dot(off, UP)));
                (
                    high.max(p[1]),
                    low.min(p[1]),
                    f64::max(across, dot(level, level).sqrt()),
                )
            })
    }

    /// The chain from `at` down, each step to the child holding the most parts.
    fn chain(&self, at: usize) -> Vec<usize> {
        let mut chain = vec![at];
        while let Some(&next) = (self.children[*chain.last().unwrap_or(&at)].iter())
            .max_by_key(|&&c| (self.subtree(c).len(), std::cmp::Reverse(c)))
        {
            chain.push(next);
        }
        chain
    }

    /// The child of `at` reaching highest.
    fn highest(&self, at: usize) -> Option<usize> {
        self.children[at]
            .iter()
            .copied()
            .max_by(|&a, &b| self.reach(a, at).0.total_cmp(&self.reach(b, at).0))
    }
}

/// `roles` along `chain`, in order, every part past them `other`.
fn along(chain: &[usize], roles: &[Role], into: &mut [Role]) {
    for (k, &at) in chain.iter().enumerate() {
        into[at] = roles.get(k).copied().unwrap_or(Role::Other);
    }
}

/// From the chest up: neck parts, the last the head; the neck of one part only is the head.
fn neck_and_head(tree: &Tree<'_>, start: usize, into: &mut [Role]) {
    let mut chain = vec![start];
    let mut at = start;
    while let Some(next) = tree.highest(at) {
        chain.push(next);
        at = next;
    }
    for (k, &part) in chain.iter().enumerate() {
        into[part] = if k + 1 == chain.len() {
            Role::Head
        } else {
            Role::Neck
        };
    }
}

/// The chest's chains: the one reaching highest the neck and head, the two reaching farthest
/// across the arms.
fn chest(tree: &Tree<'_>, chest: usize, into: &mut [Role]) {
    into[chest] = Role::Chest;
    let head = tree.highest(chest);
    if let Some(head) = head {
        neck_and_head(tree, head, into);
    }
    let mut arms: Vec<usize> = tree.children[chest]
        .iter()
        .copied()
        .filter(|&c| Some(c) != head)
        .collect();
    arms.sort_by(|&a, &b| tree.reach(b, chest).2.total_cmp(&tree.reach(a, chest).2));
    for &arm in arms.iter().take(2) {
        let chain = tree.chain(arm);
        let limb = [Role::UpperArm, Role::LowerArm, Role::Hand];
        let skip = usize::from(chain.len() > limb.len());
        along(&chain[skip..], &limb, into);
    }
}

/// The roles of `parts` by their tree alone.
pub(super) fn roles(bones: &[Bone], parts: &[Part]) -> Vec<Role> {
    let mut children = vec![Vec::new(); parts.len()];
    for (at, part) in parts.iter().enumerate() {
        if let Some(parent) = part.parent {
            children[parent].push(at);
        }
    }
    let tree = Tree {
        bones,
        parts,
        children,
    };
    let mut roles = vec![Role::Other; parts.len()];
    // Parts are depth first from the root: the meeting nearest the root is the one least deep.
    let depth = |at: usize| std::iter::successors(Some(at), |&k| parts[k].parent).count();
    let meeting = (0..parts.len())
        .filter(|&at| tree.children[at].len() >= 3)
        .min_by_key(|&at| depth(at));
    let Some(pelvis) = meeting else {
        return roles;
    };
    roles[pelvis] = Role::Pelvis;
    let up = tree.highest(pelvis);
    let hip = tree.origin(pelvis)[1];
    let legs = tree.children[pelvis]
        .iter()
        .copied()
        .filter(|&c| Some(c) != up && tree.reach(c, pelvis).1 < hip);
    let mut legs: Vec<usize> = legs.collect();
    legs.sort_by_key(|&c| (std::cmp::Reverse(tree.subtree(c).len()), c));
    for &leg in legs.iter().take(2) {
        along(
            &tree.chain(leg),
            &[Role::Thigh, Role::Calf, Role::Foot],
            &mut roles,
        );
    }
    let mut at = up;
    while let Some(part) = at {
        match tree.children[part].len() {
            0 => roles[part] = Role::Head,
            1 => roles[part] = Role::Spine,
            _ => chest(&tree, part, &mut roles),
        }
        at = (tree.children[part].len() == 1).then(|| tree.children[part][0]);
    }
    roles
}
