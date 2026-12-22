//! The tests' reading of the records a cook wrote: a cursor over their fields, and the table with the
//! index it opens on, read as a reader does, each range checked by its digest (`decoded.rs` reads the
//! heads it names).
use crate::hlod::chain::cell_index::INDEX_STRIDES;
use crate::hlod::chain::records::TABLE_MAGIC;
use crate::hlod::chain::*;

/// A cursor over little-endian records and the pool after them.
pub(crate) struct Reader<'a> {
    pub(crate) bytes: &'a [u8],
    pub(crate) at: usize,
    pub(crate) pool: usize,
}
impl Reader<'_> {
    pub(crate) fn word(&mut self) -> u32 {
        self.at += 4;
        u32::from_le_bytes(self.bytes[self.at - 4..self.at].try_into().unwrap())
    }
    pub(crate) fn wide(&mut self) -> usize {
        self.word() as usize | (self.word() as usize) << 32
    }
    pub(crate) fn index(&mut self) -> Value {
        match self.word() {
            u32::MAX => Value::Null,
            n => json!(n),
        }
    }
    pub(crate) fn f64(&mut self) -> f64 {
        self.at += 8;
        f64::from_le_bytes(self.bytes[self.at - 8..self.at].try_into().unwrap())
    }
    pub(crate) fn float(&mut self) -> Value {
        let value = self.f64();
        if value.is_nan() {
            Value::Null
        } else {
            json!(value)
        }
    }
    pub(crate) fn floats(&mut self, count: usize) -> Value {
        let values: Vec<Value> = (0..count).map(|_| self.float()).collect();
        if values.iter().all(Value::is_null) {
            Value::Null
        } else {
            json!(values)
        }
    }
    pub(crate) fn digest(&mut self) -> String {
        self.at += 32;
        crate::hex_of(&self.bytes[self.at - 32..self.at])
    }
    /// A pooled text: its first word and length in bytes, its UTF-8 read in the pool.
    pub(crate) fn text(&mut self) -> String {
        let (first, length) = (self.word() as usize, self.word() as usize);
        let at = self.pool + first * 4;
        String::from_utf8(self.bytes[at..at + length].to_vec()).expect("a text")
    }
    /// A pooled list: its first word and length, read in the pool.
    pub(crate) fn pooled(&mut self) -> Value {
        let (first, count) = (self.word() as usize, self.word() as usize);
        let at = self.pool + first * 4;
        let mut list = Reader {
            bytes: self.bytes,
            at,
            pool: 0,
        };
        json!((0..count).map(|_| list.index()).collect::<Vec<_>>())
    }
    /// A cluster's record, named by its rank `slot`, of HLOD cell `cell`.
    pub(crate) fn cluster(&mut self, slot: usize, cell: usize) -> Value {
        let r = self;
        let mut c = json!({"cluster":slot,"hlod":cell,"level":r.word(),"triangles":r.word(),
            "material":r.index(),"bundle":r.index(),"offset":r.index(),
            "pad":[r.word(), r.word(), r.word()],"lodError":r.float(),"parentError":r.float(),
            "sphere":r.floats(4),"parentSphere":r.floats(4),"min":r.floats(3),"max":r.floats(3)});
        assert_eq!(c["pad"], json!([0, 0, 0]));
        let facts = [(); 7].map(|_| r.word());
        c["page"] = json!({"pageBytes":facts[0],"vertexCount":facts[1],"indexCount":facts[2],
            "flags":facts[3],"uncompressedBytes":facts[4],"residentBytes":facts[5],
            "residentOffset":facts[6]});
        c
    }
}

/// The pool of `pool` words fills `bytes` exactly after its records at `at`.
pub(crate) fn filled(bytes: &[u8], at: usize, pool: usize) {
    assert_eq!(
        bytes.len(),
        at + pool * 4,
        "records, then the pool, fill the file"
    );
}

/// The records of `bytes` past a header of magic `magic` and the world roots' version.
pub(crate) fn opened<'a>(bytes: &'a [u8], magic: &[u8; 4]) -> Reader<'a> {
    assert_eq!(&bytes[..4], magic);
    let mut r = Reader {
        bytes,
        at: 4,
        pool: 0,
    };
    assert_eq!(r.word(), WORLD_ROOTS_VERSION);
    r
}

/// The range of `bin` `bytes` long at `offset`, of digest `sha256`.
pub(crate) fn ranged<'a>(bin: &'a [u8], (offset, bytes): (usize, usize), sha256: &str) -> &'a [u8] {
    let range = &bin[offset..offset + bytes];
    assert_eq!(crate::hex_of(digest_bytes(range)), sha256, "its digest");
    range
}

/// An index read whole: its slots, each before those of the pages it opens on, a slot of cells with
/// the ranks its page lists (`listed`), and each cell's entry by its rank.
#[derive(Default)]
pub(crate) struct Index {
    pub slots: Vec<Value>,
    pub entries: BTreeMap<usize, Value>,
}

/// The slot `r` lies at and all that lies under it, its page read in `bin`, added to `index`.
fn slot_under(r: &mut SlotReader, bin: &[u8], index: &mut Index) {
    let slot = json!({"offset":r.0.wide(),"bytes":r.0.word(),"kind":r.0.word(),"range":r.0.f64(),
        "bounds":r.0.floats(6),"sha256":r.0.digest(),"cells":r.0.word(),"zero":r.0.word()});
    let at = (number(&slot["offset"]), number(&slot["bytes"]));
    let page = ranged(bin, at, slot["sha256"].as_str().expect("a digest"));
    let mut own = opened(page, b"WRTI");
    let (kind, count, before) = (own.word(), own.word(), index.entries.len());
    assert_eq!(json!(kind), slot["kind"]);
    let (at, mut listed) = (index.slots.len(), Vec::new());
    index.slots.push(slot);
    let mut own = SlotReader(own);
    for _ in 0..count {
        match kind {
            1 => slot_under(&mut own, bin, index),
            _ => {
                let entry = own.entry();
                listed.push(entry["cell"].clone());
                index.entries.insert(number(&entry["cell"]), entry);
            }
        }
    }
    assert_eq!(own.0.at, page.len(), "the records fill the page");
    let slot = &mut index.slots[at];
    assert_eq!(index.entries.len() - before, number(&slot["cells"]));
    slot["listed"] = json!(listed);
}

/// A cursor over an index page's records.
struct SlotReader<'a>(Reader<'a>);
impl SlotReader<'_> {
    pub(crate) fn entry(&mut self) -> Value {
        let r = &mut self.0;
        let (cell, parent, word) = (r.word(), r.index(), r.word());
        json!({"cell":cell,"parent":parent,"level":word & 0xff,"warmup":((word >> 8) & 1) == 1,
            "grid":word >> 16,"actorLevel":r.word(),"clusters":r.word(),"groups":r.word(),
            "nodes":r.word(),"rootBundles":r.word(),"bundles":r.word(),"rows":r.word(),
            "offset":r.wide(),"recordBytes":r.word(),"headBytes":r.word(),"bounds":r.floats(6),
            "content":r.floats(6),"sha256":r.digest(),"children":r.word(),"zero":r.word()})
    }
}

/// What the table `table` over the binary `bin` states before any head is read: its version, the
/// binary and the clusters it counts, its world actors, and its index.
pub(crate) fn index_of(table: &[u8], bin: &[u8]) -> (Value, Value, Index) {
    let [header, _, slot, _, _] = INDEX_STRIDES;
    assert_eq!(table.len(), header + 8 * slot, "a table of constant size");
    let mut r = opened(table, TABLE_MAGIC);
    let [cells, actors, clusters, slots] = [(); 4].map(|_| r.word() as usize);
    let payload = json!({"bytes":r.wide(),"sha256":r.digest()});
    let section = (r.wide(), r.word() as usize);
    assert_eq!(r.word(), 0);
    let section = ranged(bin, section, &r.digest());
    let largest = [r.word(), r.word()];
    let mut top = SlotReader(r);
    let mut index = Index::default();
    (0..slots).for_each(|_| slot_under(&mut top, bin, &mut index));
    assert!(
        table[top.0.at..].iter().all(|&byte| byte == 0),
        "no other slot"
    );
    assert_eq!(index.entries.len(), cells);
    let told = json!({"version":WORLD_ROOTS_VERSION,"payload":payload,"clusters":clusters,
        "largest":largest});
    let mut out = json!({});
    let mut r = opened(section, b"WRTA");
    let [count, pool] = [(); 2].map(|_| r.word() as usize);
    assert_eq!(count, actors);
    r.pool = INDEX_STRIDES[1] + count * INDEX_STRIDES[4];
    filled(section, r.pool, pool);
    let (ids, held): (Vec<String>, Vec<Value>) = (0..count).map(|_| (r.text(), r.pooled())).unzip();
    out["worldActors"] = json!(ids);
    out["worldActorCells"] = json!(held);
    (told, out, index)
}

/// A number of the decoded table.
pub(crate) fn number(value: &Value) -> usize {
    value.as_u64().expect("a number") as usize
}
