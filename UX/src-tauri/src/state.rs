//! Trạng thái dùng chung của app: thư mục dữ liệu, hai kết nối Store, từ điển mô tả, kích hoạt, hàng đợi.
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, RwLock};

use fontatlas_describe::Dictionary;
use fontatlas_embed::{CandleEncoder, EmbedError, Encode, Manifest, bundled_manifest};
use fontatlas_store::Store;

use crate::dto::settings::BootStatusDto;
use crate::error::CmdError;
use crate::hub::Hubs;
use crate::index_bundle::{IndexSlot, RebuildState};
use crate::services::activation::ActivationApi;
use crate::services::embed::EmbedSupervisor;
use crate::services::model::ModelRuntime;
use crate::services::scan::ScanManager;

/// Cờ tiêm lỗi cho test tích hợp (không có tác dụng khi tắt).
#[derive(Default)]
pub struct Faults {
    /// `organized_record` (ghi sổ sau khi chép) trả lỗi.
    pub organized_record: std::sync::atomic::AtomicBool,
    /// Đọc lại dòng sổ `resolution(id)` SAU khi đơn vị resolve đã commit trả lỗi.
    pub resolution_readback: std::sync::atomic::AtomicBool,
    /// Sắp xếp lại / hoàn tác: tự bấm huỷ sau đơn vị thứ N (0 = tắt) để test huỷ giữa chừng mà không cần đua thời gian.
    pub resort_cancel_after: std::sync::atomic::AtomicUsize,
}

impl Faults {
    pub fn on(flag: &std::sync::atomic::AtomicBool) -> bool {
        flag.load(std::sync::atomic::Ordering::SeqCst)
    }
}

#[derive(Debug, Clone)]
pub struct AppDirs {
    pub data: PathBuf,
    pub cache: PathBuf,
    pub models: PathBuf,
}

impl AppDirs {
    /// `root` chứa tất cả (dùng cho test và `FONTATLAS_DATA_DIR` ở bản debug).
    pub fn under(root: &Path) -> Self {
        AppDirs { data: root.to_path_buf(), cache: root.join("cache"), models: root.join("models") }
    }
}

/// Hậu tố thư mục dữ liệu/cache của bản debug khi không có `FONTATLAS_DATA_DIR`.
pub const DEV_DIR_SUFFIX: &str = "-dev";

/// Hậu tố identifier của bản debug/QA: WebKit (LocalStorage), Logs, Caches của macOS đi theo identifier nên không được trùng bản cài.
pub const DEV_ID_SUFFIX: &str = ".dev";

pub fn dev_identifier(identifier: &str) -> String {
    if identifier.ends_with(DEV_ID_SUFFIX) { identifier.to_string() } else { format!("{identifier}{DEV_ID_SUFFIX}") }
}

/// `<id>-dev`, kể cả khi thư mục theo identifier dev (`<id>.dev`): GUI và `app --mcp` phải ra cùng một chỗ.
fn dev_sibling(p: &Path) -> PathBuf {
    let name = p.file_name().unwrap_or_default().to_string_lossy();
    let mut name = name.strip_suffix(DEV_ID_SUFFIX).unwrap_or(&name).to_string();
    name.push_str(DEV_DIR_SUFFIX);
    p.with_file_name(name)
}

/// Chọn thư mục. `data`/`cache` là thư mục chuẩn của hệ điều hành theo identifier (bản phát hành dùng nguyên).
/// Bản debug KHÔNG bao giờ dùng chung với bản phát hành: có `override_root` (không rỗng) thì mọi thứ nằm dưới đó, không thì thư mục hậu tố `-dev`
/// (mở thẳng một bản debug cũ từ Finder thì không có biến môi trường). Bản release bỏ qua `override_root`.
pub fn choose_dirs(debug: bool, override_root: Option<&OsStr>, data: PathBuf, cache: PathBuf) -> AppDirs {
    if debug {
        if let Some(root) = override_root.filter(|r| !r.is_empty()) {
            return AppDirs::under(Path::new(root));
        }
        let (data, cache) = (dev_sibling(&data), dev_sibling(&cache));
        let models = data.join("models");
        return AppDirs { data, cache, models };
    }
    let models = data.join("models");
    AppDirs { data, cache, models }
}

/// Bản chạy riêng, không được đụng trạng thái chung của máy (nguồn font request của phiên đăng nhập, thư mục Adobe thật):
/// mọi bản debug (dữ liệu riêng, xem `choose_dirs`) hoặc bất kỳ bản nào có `FONTATLAS_DATA_DIR`.
pub fn private_data_run(debug: bool, data_dir_env: bool) -> bool {
    debug || data_dir_env
}

/// `private_data_run` cho tiến trình hiện tại.
pub fn is_private_run() -> bool {
    private_data_run(cfg!(debug_assertions), std::env::var_os("FONTATLAS_DATA_DIR").is_some())
}

/// Tạo encoder + tên thiết bị ("metal" | "cpu") từ file model. Bản thật dùng Candle, test dùng encoder giả.
pub type EncoderFactory = Box<dyn Fn(&Path) -> Result<(Box<dyn Encode>, &'static str), EmbedError> + Send + Sync>;
pub type DiskFreeFn = Box<dyn Fn(&Path) -> std::io::Result<u64> + Send + Sync>;

/// Phần phụ thuộc môi trường, tiêm được trong test.
pub struct Deps {
    pub manifest: Manifest,
    pub encoder: EncoderFactory,
    pub disk_free: DiskFreeFn,
}

impl Deps {
    pub fn production() -> Deps {
        Deps {
            manifest: bundled_manifest(),
            encoder: Box::new(|p| {
                let e = CandleEncoder::load_best(p)?;
                let id = e.device_id();
                Ok((Box::new(e) as Box<dyn Encode>, id))
            }),
            disk_free: Box::new(fontatlas_embed::disk_free),
        }
    }
}

pub struct AppState {
    pub dirs: AppDirs,
    /// Đọc thư viện và service kích hoạt (nhận `&Mutex<Store>`). Đặt một lần khi `Store::open` thành công.
    pub store: OnceLock<Mutex<Store>>,
    /// Kết nối chỉ user.db: mọi ghi dữ liệu người dùng (không tranh khoá với lô ingest).
    pub user: OnceLock<Mutex<Store>>,
    pub dictionary: Dictionary,
    pub activation: Box<dyn ActivationApi>,
    pub boot: RwLock<BootStatusDto>,
    pub hubs: Hubs,
    pub scans: ScanManager,
    /// Danh sách việc nền cho khay "Tác vụ" (chỉ hiển thị + huỷ).
    pub tasks: crate::services::tasks::TaskHub,
    /// Móc tiêm lỗi CHỈ để test (mặc định tắt, một lần đọc cờ nguyên tử): kiểm đường lỗi sau commit mà không cần phá DB thật.
    #[doc(hidden)]
    pub faults: Faults,
    /// Các lần "Tải về máy" đang chạy theo nguồn (cờ huỷ).
    pub cloud_jobs: crate::services::cloud_download::CloudJobs,
    pub font_list_undo: crate::services::library::FontListUndo,
    /// Đối soát kích hoạt BÙ (hash bận ở lượt trước): số lượt đang chờ/đang chạy và cách chờ (mặc định ngủ ~1,5 s; test tiêm cổng sự kiện).
    pub reconcile_makeup: crate::services::activation::MakeupState,
    /// Lượt chép / sắp xếp lại Organized Library đang chạy (B7): một lúc một lượt, cờ huỷ.
    pub organize: crate::services::organized::OrganizeJob,
    /// Lượt nhập đường dẫn thả từ Finder đang chạy (G8): một lúc một lượt, cờ huỷ.
    pub imports: crate::services::import::ImportJob,
    /// Theo dõi thay đổi thư mục nguồn (FSEvents) để xếp quét lại.
    pub cloud_watch: crate::services::cloud_watch::CloudWatch,
    pub app_sets: crate::services::app_sets::AppSets,
    pub ai: crate::services::ai_connect::AiConnect,
    /// AI đang nối / đang gọi (từ `mcp.sock`).
    pub ai_presence: crate::services::ai_presence::Presence,
    /// Online Sources (Google Fonts): danh mục trong bộ nhớ, các lần tải đang chạy.
    pub gf: crate::services::gf::GfState,
    /// Library M2: hàng đợi sao chép nền vào Thư viện.
    pub library_copy: crate::services::library_copy::LibCopyState,
    /// Đang tạo bản sao lưu dữ liệu.
    pub backup_busy: std::sync::atomic::AtomicBool,
    /// Tự cập nhật; không có backend (mặc định) = tắt.
    pub update: crate::services::update::UpdateStore,
    /// Tự tải + bật font từ Google Fonts (broker): lịch sử để Hoàn tác.
    pub online: crate::services::online::OnlineState,
    pub index: IndexSlot,
    pub rebuild: RebuildState,
    pub deps: Deps,
    pub model: ModelRuntime,
    pub embed: EmbedSupervisor,
    /// Một luồng chấm tính cách một lúc.
    pub personality_running: std::sync::atomic::AtomicBool,
    pub langs: crate::services::langs::LangSupervisor,
    /// App có đang được dùng không (việc nền nặng chờ).
    pub activity: crate::services::activity::Activity,
    pub preview: OnceLock<Arc<crate::services::preview::Service>>,
    /// Máy chủ broker localhost (None khi chưa mở hoặc đã tắt).
    pub broker: Mutex<Option<fontatlas_broker::Server>>,
    /// Nguồn font request của hệ thống (Photoshop/AE hỏi font còn thiếu). Giữ để đóng khi thoát; chỉ macOS có.
    pub fontreq: Mutex<Option<Box<dyn std::any::Any + Send>>>,
    /// Mã lỗi lần mở nguồn font request gần nhất (`refused` / `timeout` / `thread`); `None` khi đang chạy hoặc chưa thử.
    /// Luồng thử lại định kỳ (services/fontreq) xoá nó khi mở được.
    pub fontreq_error: Mutex<Option<String>>,
    /// Tên probe tự kiểm sức khoẻ mà nguồn font request đã nhận (xem services/fontreq::probe). Tối đa vài mục gần nhất.
    pub fontreq_seen: Mutex<Vec<String>>,
    /// Báo luồng thử lại dừng (thoát app).
    pub fontreq_stop: std::sync::atomic::AtomicBool,
    /// Chỉ app thật (lib.rs `run`) bật: cho phép đăng ký thứ có phạm vi CẢ phiên đăng nhập (nguồn font request). Test và
    /// công cụ dựng `AppState` thì để tắt.
    pub system_hooks: std::sync::atomic::AtomicBool,
}

impl AppState {
    pub fn new(dirs: AppDirs, activation: Box<dyn ActivationApi>) -> Arc<AppState> {
        Self::with_deps(dirs, activation, Deps::production())
    }

    pub fn with_deps(dirs: AppDirs, activation: Box<dyn ActivationApi>, deps: Deps) -> Arc<AppState> {
        Arc::new(AppState {
            dirs,
            store: OnceLock::new(),
            user: OnceLock::new(),
            dictionary: Dictionary::bundled(),
            activation,
            boot: RwLock::new(BootStatusDto::default()),
            hubs: Hubs::default(),
            scans: ScanManager::default(),
            tasks: Default::default(),
            faults: Faults::default(),
            cloud_jobs: Default::default(),
            font_list_undo: Default::default(),
            imports: Default::default(),
            organize: Default::default(),
            reconcile_makeup: Default::default(),
            cloud_watch: Default::default(),
            app_sets: Default::default(),
            ai: Default::default(),
            ai_presence: Default::default(),
            gf: Default::default(),
            library_copy: Default::default(),
            backup_busy: Default::default(),
            update: Default::default(),
            online: Default::default(),
            index: RwLock::new(None),
            rebuild: RebuildState::default(),
            deps,
            model: ModelRuntime::default(),
            embed: EmbedSupervisor::default(),
            personality_running: Default::default(),
            langs: Default::default(),
            activity: Default::default(),
            preview: OnceLock::new(),
            broker: Mutex::new(None),
            fontreq: Mutex::new(None),
            fontreq_error: Mutex::new(None),
            fontreq_seen: Mutex::new(Vec::new()),
            fontreq_stop: std::sync::atomic::AtomicBool::new(false),
            system_hooks: std::sync::atomic::AtomicBool::new(false),
        })
    }

    fn unavailable() -> CmdError {
        CmdError::new("store_unavailable", "kho dữ liệu chưa mở được")
    }

    pub fn store(&self) -> Result<&Mutex<Store>, CmdError> {
        self.store.get().ok_or_else(Self::unavailable)
    }

    pub fn user(&self) -> Result<&Mutex<Store>, CmdError> {
        self.user.get().ok_or_else(Self::unavailable)
    }

    /// Khoá ngắn quanh `f` (không giữ qua I/O dài hay callback).
    pub fn with_store<T>(&self, f: impl FnOnce(&mut Store) -> Result<T, CmdError>) -> Result<T, CmdError> {
        let mut g = self.store()?.lock().map_err(|_| CmdError::internal("khoá store bị hỏng"))?;
        f(&mut g)
    }

    pub fn with_user<T>(&self, f: impl FnOnce(&mut Store) -> Result<T, CmdError>) -> Result<T, CmdError> {
        let mut g = self.user()?.lock().map_err(|_| CmdError::internal("khoá user bị hỏng"))?;
        f(&mut g)
    }
}
