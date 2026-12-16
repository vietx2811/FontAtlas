//! Fixture nhập FontExplorer X: tổng hợp 100%, không lấy gì từ dữ liệu thật.
//! Phần 1: thư viện font giả (đổi tên từ font mẫu OFL). Phần 2: mô tả logic của một thư viện FEX.
//! Phần 3: `write_fex_db` ghi mô tả đó ra `FontDatabase.db` theo schema FEX.
use std::path::{Path, PathBuf};

use rusqlite::{Connection, params};

pub const BULK: usize = 2000;

/// (family, style, PostScript). Tên Việt ở dạng NFC.
pub const NAMED: [(&str, &str, &str); 6] = [
    ("Fex Alpha", "Regular", "FexAlpha-Regular"),
    ("Fex Alpha", "Bold", "FexAlpha-Bold"),
    ("Fex Beta", "Regular", "FexBeta-Regular"),
    ("Chữ Đẹp Việt", "Đậm Nghiêng", "ChuDepViet-DamNghieng"),
    ("Fex Gamma", "Regular", "FexGamma-Regular"),
    // cùng PostScript + family ở hai file: xem `write_library`
    ("Fex Twin", "Regular", "FexTwin-Regular"),
];

/// Font mà FEX còn nhớ nhưng thư viện không có (file đã mất trước khi thêm nguồn).
pub const GONE: (&str, &str, &str) = ("Fex Gone", "Regular", "FexGone-Regular");

pub fn bulk_name(i: usize) -> (String, String, String) {
    (format!("Fex Bulk {i:04}"), "Regular".into(), format!("FexBulk{i:04}-Regular"))
}

fn base() -> Vec<u8> {
    let p = Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/bebas_neue.ttf");
    std::fs::read(p).unwrap()
}

fn name_table(family: &str, style: &str, ps: &str) -> Vec<u8> {
    let records = [(1u16, family.to_string()), (2, style.to_string()), (4, format!("{family} {style}")), (6, ps.to_string())];
    let mut head = Vec::new();
    let mut strings = Vec::new();
    for (id, value) in &records {
        let bytes: Vec<u8> = value.encode_utf16().flat_map(u16::to_be_bytes).collect();
        // Windows, Unicode BMP, en-US
        for v in [3u16, 1, 0x409, *id, bytes.len() as u16, strings.len() as u16] {
            head.extend_from_slice(&v.to_be_bytes());
        }
        strings.extend(bytes);
    }
    let count = records.len() as u16;
    let mut out = Vec::new();
    for v in [0u16, count, 6 + count * 12] {
        out.extend_from_slice(&v.to_be_bytes());
    }
    out.extend(head);
    out.extend(strings);
    out
}

/// Thay bảng `name`: nối bảng mới vào cuối file rồi trỏ mục thư mục bảng sang đó.
pub fn renamed(font: &[u8], family: &str, style: &str, ps: &str) -> Vec<u8> {
    let mut out = font.to_vec();
    out.resize(out.len().next_multiple_of(4), 0);
    let table = name_table(family, style, ps);
    let offset = out.len() as u32;
    let len = table.len() as u32;
    out.extend_from_slice(&table);
    out.resize(out.len().next_multiple_of(4), 0);
    let sum = out[offset as usize..].chunks(4).fold(0u32, |a, c| a.wrapping_add(u32::from_be_bytes([c[0], c[1], c[2], c[3]])));
    let tables = u16::from_be_bytes([out[4], out[5]]) as usize;
    let at = (0..tables).map(|i| 12 + i * 16).find(|&at| &out[at..at + 4] == b"name").expect("font mẫu có bảng name");
    out[at + 4..at + 8].copy_from_slice(&sum.to_be_bytes());
    out[at + 8..at + 12].copy_from_slice(&offset.to_be_bytes());
    out[at + 12..at + 16].copy_from_slice(&len.to_be_bytes());
    out
}

/// Ghi thư viện vào `dir`: các font có tên, bản trùng của "Fex Twin", `bulk` font hàng loạt, ba file hỏng.
pub fn write_library(dir: &Path, bulk: usize) -> Vec<PathBuf> {
    let font = base();
    std::fs::create_dir_all(dir.join("Trùng lặp")).unwrap();
    let mut written = Vec::new();
    let mut put = |path: PathBuf, bytes: &[u8]| {
        std::fs::write(&path, bytes).unwrap();
        written.push(path);
    };
    for (family, style, ps) in NAMED {
        put(dir.join(format!("{ps}.ttf")), &renamed(&font, family, style, ps));
    }
    let (family, style, ps) = NAMED[5];
    let mut twin = renamed(&font, family, style, ps);
    twin.extend_from_slice(b"twin");
    put(dir.join("Trùng lặp").join(format!("{ps}.ttf")), &twin);
    for i in 0..bulk {
        let (family, style, ps) = bulk_name(i);
        put(dir.join(format!("{ps}.ttf")), &renamed(&font, &family, &style, &ps));
    }
    put(dir.join("hong-rong.ttf"), b"");
    put(dir.join("hong-cut.otf"), &font[..200]);
    put(dir.join("hong-rac.ttf"), &[0x5a; 4096]);
    written
}

/// Một dòng `fonts` trong FEX.
#[derive(Clone, Debug)]
pub struct Font {
    pub family: String,
    pub style: String,
    pub ps: String,
    pub rating: u8,
    pub label: u8,
}

/// Một dòng `containers` (một file), chứa một hay nhiều font.
#[derive(Clone, Debug)]
pub struct Container {
    /// Đường dẫn FEX ghi lại; không tồn tại thật (việc ghép không dựa vào path).
    pub path: String,
    pub fonts: Vec<Font>,
    pub activated: bool,
    pub broken: bool,
    /// `containers.labelColorID`; chỉ dùng khi `fonts.labelColorID` = 0.
    pub label: u8,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// sourceItems type 7
    User,
    /// type 7 có dòng trong smartGroupRules (mã luật chưa biết nghĩa)
    Ruled,
    /// type 31, con type 32 (tên con) hoặc 33
    App { child: Option<&'static str> },
    /// type 6: Smart Set mặc định của FEX
    Smart,
}

#[derive(Clone, Debug)]
pub struct Set {
    pub kind: Kind,
    pub title: &'static str,
    /// containerID (chỉ số trong `Library::containers` + 1)
    pub containers: Vec<usize>,
}

#[derive(Clone, Debug)]
pub struct Library {
    pub containers: Vec<Container>,
    pub sets: Vec<Set>,
}

fn font((family, style, ps): (&str, &str, &str), rating: u8, label: u8) -> Font {
    Font { family: family.into(), style: style.into(), ps: ps.into(), rating, label }
}

fn container(fonts: Vec<Font>, activated: bool) -> Container {
    let path = format!("/Volumes/KhongTonTai/Phông chữ/{}.ttf", fonts[0].ps);
    Container { path, fonts, activated, broken: false, label: 0 }
}

/// `labelColorID` → tag "Label <id>". `fonts` khác 0 thì thắng; bằng 0 thì lấy của `containers`.
pub const LABEL_FONT: u8 = 2;
pub const LABEL_FILE: u8 = 5;

/// Thư viện FEX mẫu. containerID: 1 = Alpha (2 face), 2 = Beta, 3 = tên Việt, 4 = Gamma, 5 = Twin,
/// 6 = `GONE`, 7 = file hỏng, từ 8 là hàng loạt.
pub fn sample(bulk: usize) -> Library {
    let mut containers = vec![
        container(vec![font(NAMED[0], 4, 0), font(NAMED[1], 0, 0)], true),
        // Beta: nhãn ở cả hai nơi (của font thắng); tên Việt: chỉ ở file
        Container { label: 3, ..container(vec![font(NAMED[2], 0, LABEL_FONT)], false) },
        Container { label: LABEL_FILE, ..container(vec![font(NAMED[3], 0, 0)], false) },
        container(vec![font(NAMED[4], 0, 0)], false),
        container(vec![font(NAMED[5], 0, 0)], false),
        container(vec![font(GONE, 5, 0)], true),
        Container { broken: true, ..container(vec![font(("Fex Broken", "Regular", "FexBroken-Regular"), 0, 0)], false) },
    ];
    let first_bulk = containers.len() + 1;
    for i in 0..bulk {
        let (f, s, p) = bulk_name(i);
        containers.push(container(vec![font((&f, &s, &p), 0, 0)], false));
    }
    let set = |kind, title, containers| Set { kind, title, containers };
    let sets = vec![
        set(Kind::User, "Khách A", vec![1, 6]),
        set(Kind::User, "Dự án Tết – Đặc biệt", vec![2, 3, 5]),
        set(Kind::User, "Set rỗng", vec![]),
        set(Kind::User, "Rất lớn", (first_bulk..first_bulk + bulk).collect()),
        set(Kind::App { child: Some("Poster") }, "InDesign", vec![4]),
        set(Kind::App { child: None }, "Illustrator", vec![]),
        set(Kind::Smart, "Recently Added", vec![1]),
        set(Kind::Ruled, "Set có luật", vec![2]),
    ];
    Library { containers, sets }
}

/// DDL do Lead chép từ schema FEX (chỉ cấu trúc). `fonts` bị cắt trong bản gốc: cột `extraUnknown`
/// đại diện cho các cột chưa thấy, parser phải đọc theo tên cột.
const DDL: &str = "
CREATE TABLE sourceItems (serialID INTEGER, type INTEGER, title TEXT, labelColorID INTEGER DEFAULT 0, sortDirection INTEGER DEFAULT 0, specialFlag INTEGER DEFAULT 0, selectedColumnIdentifier TEXT DEFAULT 'main', comment TEXT DEFAULT '', parentSerialID INTEGER DEFAULT 0);
CREATE TABLE setContainers (serialID INTEGER, containerID INTEGER);
CREATE TABLE smartGroupRules (serialID INTEGER, baseCriteria INTEGER, subCriteria INTEGER, value TEXT);
CREATE TABLE containers (containerID INTEGER PRIMARY KEY, count, path TEXT, familyName TEXT, format INTEGER, encoding INTEGER, fontID INTEGER, isBroken INTEGER, isMultifile INTEGER, copyrigth TEXT, version TEXT, trademark TEXT, description TEXT, manufacturer TEXT, vendorURL TEXT, designer TEXT, designerURL TEXT, license TEXT, licenseURL TEXT, isInSystemFolder INTEGER, isSystemFont INTEGER, alias BLOB, comment TEXT DEFAULT '', vendorID INTEGER, windowsFamily TEXT, embeddingRights INTEGER, labelColorID INTEGER, lastActivated INTEGER, addedDate INTEGER, activate INTEGER DEFAULT 0, hasLanguageSupportInfo INTEGER DEFAULT 0, licenseCount INTEGER, licenseName TEXT DEFAULT '', licenseLocation TEXT DEFAULT '', licenseComment TEXT DEFAULT '', isSkyFont INTEGER DEFAULT 0, licenseCustom1 TEXT DEFAULT '', licenseCustom2 TEXT DEFAULT '', licenseCustom3 TEXT DEFAULT '', licenseCustom4 TEXT DEFAULT '', licenseCustom5 TEXT DEFAULT '', bookmarkData BLOB DEFAULT NULL, isTypekit INTEGER DEFAULT 0, isMLSFont INTEGER DEFAULT 0, lastDeactivated INTEGER DEFAULT 0, isInitialImport INTEGER DEFAULT 0);
CREATE TABLE fonts (containerID INTEGER, fileName TEXT, psName TEXT, fullName TEXT, familyName TEXT, uniqueName TEXT, style TEXT, isBroken INTEGER, rating INTEGER, comment TEXT DEFAULT '', labelColorID INTEGER, ascender REAL, descender REAL, disable INTEGER DEFAULT 0, taggingUsages TEXT DEFAULT '', taggingThemes TEXT DEFAULT '', taggingCategories TEXT DEFAULT '', supportedLanguages TEXT DEFAULT '', extraUnknown TEXT DEFAULT '');
CREATE TABLE fontClassifications (fontClassificationID INTEGER PRIMARY KEY, parentID INTEGER, isCustom INTEGER, sortIndex INTEGER, title TEXT, title_de TEXT DEFAULT '', title_fr TEXT DEFAULT '', title_jp TEXT DEFAULT '', description, description_de TEXT DEFAULT '', description_fr TEXT DEFAULT '', description_jp TEXT DEFAULT '');
";

pub fn write_fex_db(lib: &Library, path: &Path) {
    let mut c = Connection::open(path).unwrap();
    c.execute_batch(DDL).unwrap();
    let tx = c.transaction().unwrap();
    for (i, k) in lib.containers.iter().enumerate() {
        let id = (i + 1) as i64;
        let first = &k.fonts[0];
        tx.execute(
            "INSERT INTO containers(containerID, count, path, familyName, isBroken, isMultifile, activate, labelColorID) VALUES (?1,?2,?3,?4,?5,0,?6,?7)",
            params![id, k.fonts.len() as i64, k.path, first.family, k.broken, k.activated, k.label],
        )
        .unwrap();
        for f in &k.fonts {
            tx.execute(
                "INSERT INTO fonts(containerID, fileName, psName, fullName, familyName, style, isBroken, rating, labelColorID, disable) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,0)",
                params![id, format!("{}.ttf", f.ps), f.ps, format!("{} {}", f.family, f.style), f.family, f.style, k.broken, f.rating, f.label],
            )
            .unwrap();
        }
    }
    let mut serial = 0i64;
    let mut add = |kind: i64, title: &str, parent: i64| {
        serial += 1;
        tx.execute("INSERT INTO sourceItems(serialID, type, title, parentSerialID) VALUES (?1,?2,?3,?4)", params![serial, kind, title, parent]).unwrap();
        serial
    };
    let mut members = Vec::new();
    let mut ruled = Vec::new();
    for s in &lib.sets {
        let holder = match s.kind {
            Kind::User => add(7, s.title, 0),
            Kind::Ruled => {
                let id = add(7, s.title, 0);
                ruled.push(id);
                id
            }
            Kind::Smart => {
                let id = add(6, s.title, 0);
                ruled.push(id);
                id
            }
            Kind::App { child } => {
                let parent = add(31, s.title, 0);
                match child {
                    Some(t) => add(32, t, parent),
                    None => add(33, "", parent),
                }
            }
        };
        members.extend(s.containers.iter().map(|&k| (holder, k as i64)));
    }
    for (holder, k) in members {
        tx.execute("INSERT INTO setContainers(serialID, containerID) VALUES (?1,?2)", params![holder, k]).unwrap();
    }
    for id in ruled {
        tx.execute("INSERT INTO smartGroupRules(serialID, baseCriteria, subCriteria, value) VALUES (?1,1,1,'x')", [id]).unwrap();
    }
    tx.commit().unwrap();
}
