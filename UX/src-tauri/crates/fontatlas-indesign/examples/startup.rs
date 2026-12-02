//! Cài/gỡ/xem trạng thái startup script InDesign ở thư mục prefs thật (dùng để thử tay và đo).
//! Dùng: startup <install|remove|status> <broker.json> [prefs_root]
use fontatlas_indesign::{StartupInstaller, default_prefs_root};

fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 3 {
        eprintln!("startup <install|remove|status> <broker.json> [prefs_root]");
        std::process::exit(2);
    }
    let root = a.get(3).map(Into::into).or_else(default_prefs_root).expect("HOME");
    let i = StartupInstaller::new(root, &a[2], env!("CARGO_PKG_VERSION"));
    match a[1].as_str() {
        "install" => i.install().iter().for_each(|r| println!("{:?} -> {:?}", r.target.dir, r.result)),
        "remove" => println!("{:?}", i.remove()),
        _ => println!("{:?}", i.status()),
    }
}
