//! Memory used by this app and everything it started (WebView2, claude, shells), for the status bar.
//! Uses each process's working set, which counts shared pages in every process that maps them,
//! so the total is a little higher than Task Manager's "private" numbers.

use std::collections::HashSet;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

#[tauri::command(async)]
pub fn memory_mb() -> u64 {
    let Ok(mut sys) = System::new() else { return 0 };
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_memory());
    let me = Pid::from_u32(std::process::id());
    let mut family: HashSet<Pid> = HashSet::from([me]);
    // Parents are not listed before children, so repeat until no new process joins.
    loop {
        let before = family.len();
        for (pid, p) in sys.processes() {
            if p.parent().is_some_and(|pp| family.contains(&pp)) {
                family.insert(*pid);
            }
        }
        if family.len() == before {
            break;
        }
    }
    let bytes: u64 = family.iter().filter_map(|p| sys.process(*p)).map(|p| p.memory()).sum();
    bytes / (1024 * 1024)
}
