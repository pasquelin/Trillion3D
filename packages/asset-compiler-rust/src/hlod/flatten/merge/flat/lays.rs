//! The coordinates a merged cell's meshes are laid at, made once in a compile however many cells
//! lay them. A cell lays each source mesh it bakes on at its first part's unwrap (`laid_of`), and
//! the cells of every level over an object take the same part — the same cut of the same source,
//! placed the same, when their layers take one LOD of it —: the cells above lay what the cells
//! below laid already. Each lay is kept under the fingerprint of everything it reads (`key`): the
//! part's positions, attributes and triangles, whether it is mirrored, whether the meshes are laid
//! out together, the unwrap and, for the old layout alone (`legacy`), the atlas's side — every
//! other unwrap reads no side. A cell finding its lay kept reads it, to the bit what its own
//! unwrap makes; one asking it while another makes it makes it too, never waits — a wait inside
//! the pool's work could wait on itself —, and the first kept stands. The kept lays stop growing
//! at a share of the job's RAM allowance (`Lays::new`): a lay past it is made and not kept.
use super::Part;
use crate::hlod::chain::cover::attributes_print;
use crate::hlod::options::HlodUvMethod;
use crate::support::digest::Fingerprint;
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, PoisonError};

/// A mesh's coordinates per corner of its triangles.
type Coordinates = Vec<[[f64; 2]; 3]>;

/// The share of the job's RAM allowance the kept lays may hold: one sixteenth.
const KEPT_SHARE: usize = 16;

/// The lays kept, by their key, and the bytes they hold.
#[derive(Default)]
struct Kept {
    lays: HashMap<[u8; 32], Coordinates>,
    bytes: usize,
}

/// The lays a compile made and kept, and how many were asked and made.
pub(crate) struct Lays {
    kept: Mutex<Kept>,
    room: usize,
    asked: AtomicUsize,
    made: AtomicUsize,
}

impl Lays {
    /// No lay kept yet, at most a share of `allowance` bytes ever kept (`KEPT_SHARE`).
    pub(crate) fn new(allowance: usize) -> Self {
        Self {
            kept: Mutex::new(Kept::default()),
            room: allowance / KEPT_SHARE,
            asked: AtomicUsize::new(0),
            made: AtomicUsize::new(0),
        }
    }

    /// The lays asked and those made: the others were read.
    pub(crate) fn counts(&self) -> (usize, usize) {
        let load = |count: &AtomicUsize| count.load(Ordering::Relaxed);
        (load(&self.asked), load(&self.made))
    }

    /// `part`'s coordinates as `lay` makes them, laid out `together` with the others or alone by
    /// `method` for an atlas `side` texels wide: read where a cell made them already, else made and
    /// kept while the kept lays fit their room.
    pub(super) fn of(
        &self,
        part: &Part,
        (together, method, side): (bool, HlodUvMethod, usize),
        lay: impl FnOnce() -> Coordinates,
    ) -> Coordinates {
        self.asked.fetch_add(1, Ordering::Relaxed);
        let key = key(part, (together, method, side));
        let kept = || self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(laid) = kept().lays.get(&key) {
            return laid.clone();
        }
        self.made.fetch_add(1, Ordering::Relaxed);
        let laid = lay();
        let bytes = std::mem::size_of_val(laid.as_slice());
        let mut kept = kept();
        if !kept.lays.contains_key(&key) && kept.bytes + bytes <= self.room {
            kept.bytes += bytes;
            kept.lays.insert(key, laid.clone());
        }
        laid
    }
}

/// The fingerprint of what laying `part` out reads (module doc).
fn key(part: &Part, (together, method, side): (bool, HlodUvMethod, usize)) -> [u8; 32] {
    let (positions, carried, indices) = &part.geometry;
    let mut print = Fingerprint::default();
    let read_side = if method == HlodUvMethod::Legacy {
        side
    } else {
        0
    };
    print.flag(together).flag(part.mirrored);
    print.text(&format!("{method:?}")).size(read_side);
    print.f32s(positions).u32s(indices);
    attributes_print(&mut print, carried);
    print.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A part of one triangle at `x` metres along x.
    fn part(x: f32) -> Part {
        let positions = vec![x, 0.0, 0.0, x + 1.0, 0.0, 0.0, x, 1.0, 0.0];
        Part {
            material: None,
            mesh: 0,
            mirrored: false,
            geometry: (positions, Vec::new(), vec![0, 1, 2]),
        }
    }

    /// The coordinates of a mesh of one triangle, every corner at `value`.
    fn at(value: f64) -> Coordinates {
        vec![[[value; 2]; 3]]
    }

    // Behaviour: a lay reads no side but the old layout's, so one part laid for two atlas sides is
    // one lay, read the second time, while the old layout lays it again for another side, and a
    // part placed elsewhere or laid out together is laid again; with no room, nothing is kept and
    // every lay is made.
    #[test]
    fn a_lay_is_read_again_unless_what_it_reads_changed() {
        let lays = Lays::new(1 << 30);
        let lay = |x: f32, how: (bool, HlodUvMethod, usize), value: f64| {
            lays.of(&part(x), how, || at(value))
        };
        let patches = |side| (false, HlodUvMethod::Patches, side);
        let legacy = |side| (false, HlodUvMethod::Legacy, side);
        assert_eq!(lay(0.0, patches(256), 1.0), at(1.0));
        assert_eq!(lay(0.0, patches(1024), 2.0), at(1.0), "read");
        assert_eq!(lays.counts(), (2, 1));
        assert_eq!(lay(0.0, legacy(256), 3.0), at(3.0));
        assert_eq!(lay(0.0, legacy(1024), 4.0), at(4.0));
        assert_eq!(lay(5.0, patches(256), 5.0), at(5.0));
        assert_eq!(lay(0.0, (true, HlodUvMethod::Patches, 256), 6.0), at(6.0));
        assert_eq!(lays.counts(), (6, 5));
        let none = Lays::new(0);
        for value in [7.0, 8.0] {
            assert_eq!(none.of(&part(0.0), patches(256), || at(value)), at(value));
        }
        assert_eq!(none.counts(), (2, 2));
    }
}
