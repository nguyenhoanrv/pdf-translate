//! Cây tiến trình của một lần chạy lõi: lõi Python sinh tiến trình con (pdf2zh_next, BabelDOC, OCRmyPDF), nên dừng lõi là dừng
//! cả cây, kể cả phần còn sót sau khi tiến trình chính đã thoát.
//!
//! - Unix: tiến trình chạy trong process group riêng (pgid bằng pid của nó). Xin dừng là SIGTERM cho cả group (lõi dọn dẹp, ghi
//!   `cancelled`, thoát mã 130); buộc dừng là SIGKILL.
//! - Windows: không có process group kiểu Unix và không có SIGTERM. Ngay sau khi spawn, tiến trình được đưa vào một Job Object có cờ
//!   KILL_ON_JOB_CLOSE; tiến trình con của nó tự vào cùng job. Buộc dừng là kết thúc cả job; đóng handle của job, kể cả khi app chết
//!   đột ngột, cũng kết thúc mọi tiến trình còn trong đó. Xin dừng êm đi đường khác do người gọi giữ: đóng stdin của lõi (lõi dịch chạy
//!   với `--cancel-on-stdin-eof`, trợ lý thoát khi hết stdin). Lõi chạy với CREATE_NO_WINDOW để không bật cửa sổ console; tiến trình
//!   con của nó dùng chung console ẩn đó.
//!
//! Mọi hàm nhận pid của tiến trình chính, như trả về từ `adopt`. Windows hay dùng lại pid ngay, nên mỗi job mang một số thế hệ: lệnh
//! buộc dừng hẹn giờ của `request_stop` chỉ chạm tới đúng job nó nhắm, không chạm job mới tình cờ cùng pid.

use std::time::Duration;
use tokio::process::{Child, Command};

/// Đặt cách spawn để `adopt` gom được cả cây: Unix process group riêng, Windows không cửa sổ console.
pub fn configure(cmd: &mut Command) {
    #[cfg(unix)]
    cmd.process_group(0);
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

/// Lệnh ngắn đồng bộ (thử lõi, git) không bật cửa sổ console trên Windows; nơi khác không làm gì.
pub fn no_window(cmd: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

/// Nhận một tiến trình vừa spawn (đã qua `configure`); trả về pid dùng cho các hàm khác, None nếu nó đã thoát. Windows: không gắn
/// được job thì giết ngay tiến trình đó và trả None, vì không có job thì không dừng được cây của nó.
pub fn adopt(child: &mut Child) -> Option<i32> {
    let pid = child.id()? as i32;
    #[cfg(windows)]
    if !windows::adopt(pid, child.raw_handle()?) {
        let _ = child.start_kill();
        return None;
    }
    Some(pid)
}

/// Buộc dừng cả cây ngay; false nếu cây không còn (hoặc không thuộc về ta).
pub fn kill(pid: i32) -> bool {
    #[cfg(unix)]
    {
        signal(pid, libc::SIGKILL)
    }
    #[cfg(windows)]
    {
        windows::terminate(pid, None)
    }
}

/// Xin cả cây dừng (Unix: SIGTERM; Windows: người gọi đã đóng stdin của lõi), rồi buộc dừng nếu sau `grace` cây vẫn còn.
pub fn request_stop(pid: i32, grace: Duration) {
    #[cfg(unix)]
    signal(pid, libc::SIGTERM);
    #[cfg(windows)]
    let generation = windows::generation(pid);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(grace).await;
        #[cfg(unix)]
        if alive(pid) {
            kill(pid);
        }
        #[cfg(windows)]
        if let Some(generation) = generation {
            windows::terminate(pid, Some(generation));
        }
    });
}

/// SIGTERM cho cả group (chỉ Unix; test dùng để thử lõi tự dọn dẹp).
#[cfg(unix)]
pub fn signal(pid: i32, signal: i32) -> bool {
    // SAFETY: killpg chỉ gửi tín hiệu tới process group do chính ta tạo (pgid == pid của con).
    unsafe { libc::killpg(pid, signal) == 0 }
}

/// Cây còn tiến trình nào sống không.
pub fn alive(pid: i32) -> bool {
    #[cfg(unix)]
    {
        signal(pid, 0) // tín hiệu 0 chỉ kiểm tra group có tồn tại, không gửi gì
    }
    #[cfg(windows)]
    {
        windows::alive(pid)
    }
}

/// Dọn mọi tiến trình còn sót trong cây sau khi tiến trình chính đã thoát, rồi bỏ cây. Unix: SIGTERM, chờ tới 2 giây, rồi SIGKILL.
/// Windows: phần còn sót là tiến trình mồ côi không ai đóng stdin cho, nên kết thúc cả job ngay.
pub async fn sweep(pid: i32) {
    #[cfg(unix)]
    if alive(pid) {
        signal(pid, libc::SIGTERM);
        for _ in 0..20 {
            tokio::time::sleep(Duration::from_millis(100)).await;
            if !alive(pid) {
                return;
            }
        }
        kill(pid);
    }
    #[cfg(windows)]
    {
        if alive(pid) {
            windows::terminate(pid, None);
        }
        windows::forget(pid);
    }
}

#[cfg(windows)]
mod windows {
    use std::collections::HashMap;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::{Mutex, OnceLock};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectBasicAccountingInformation, JobObjectExtendedLimitInformation,
        QueryInformationJobObject, SetInformationJobObject, TerminateJobObject, JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    struct Job {
        generation: u64,
        handle: OwnedHandle,
    }

    /// Job của từng cây, theo pid của tiến trình chính. Bỏ khỏi bảng là đóng handle, và KILL_ON_JOB_CLOSE kết thúc phần còn lại.
    fn jobs() -> &'static Mutex<HashMap<i32, Job>> {
        static JOBS: OnceLock<Mutex<HashMap<i32, Job>>> = OnceLock::new();
        JOBS.get_or_init(Default::default)
    }

    static NEXT_GENERATION: AtomicU64 = AtomicU64::new(1);

    pub fn adopt(pid: i32, process: RawHandle) -> bool {
        // SAFETY: gọi API Win32 với handle hợp lệ (handle tiến trình do tokio giữ còn sống trong lúc gọi; job vừa tạo do ta sở hữu).
        unsafe {
            let raw_job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if raw_job.is_null() {
                return false;
            }
            let handle = OwnedHandle::from_raw_handle(raw_job as RawHandle);
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let job = handle.as_raw_handle() as _;
            let size = std::mem::size_of_val(&limits) as u32;
            if SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits as *const _ as _, size) == 0
                || AssignProcessToJobObject(job, process as _) == 0
            {
                return false;
            }
            let generation = NEXT_GENERATION.fetch_add(1, Ordering::Relaxed);
            jobs().lock().unwrap().insert(pid, Job { generation, handle });
            true
        }
    }

    pub fn generation(pid: i32) -> Option<u64> {
        jobs().lock().unwrap().get(&pid).map(|j| j.generation)
    }

    /// Kết thúc job của `pid`; với `only` thì chỉ khi job đó vẫn là thế hệ `only` (lệnh hẹn giờ không chạm job mới cùng pid).
    pub fn terminate(pid: i32, only: Option<u64>) -> bool {
        let jobs = jobs().lock().unwrap();
        let Some(job) = jobs.get(&pid).filter(|j| only.is_none_or(|g| g == j.generation)) else {
            return false;
        };
        // SAFETY: handle job còn sống trong bảng.
        unsafe { TerminateJobObject(job.handle.as_raw_handle() as _, 1) != 0 }
    }

    pub fn alive(pid: i32) -> bool {
        let jobs = jobs().lock().unwrap();
        let Some(job) = jobs.get(&pid) else {
            return false;
        };
        // SAFETY: handle job còn sống trong bảng; bộ đệm đúng kiểu và cỡ của lớp thông tin được hỏi.
        unsafe {
            let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = std::mem::zeroed();
            let size = std::mem::size_of_val(&info) as u32;
            let ok = QueryInformationJobObject(job.handle.as_raw_handle() as _, JobObjectBasicAccountingInformation, &mut info as *mut _ as _,
                                               size, std::ptr::null_mut());
            ok != 0 && info.ActiveProcesses > 0
        }
    }

    pub fn forget(pid: i32) {
        jobs().lock().unwrap().remove(&pid);
    }
}
