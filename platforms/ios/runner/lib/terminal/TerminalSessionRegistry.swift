/// Accessed only on the terminal server queue. Keep one undelivered code per
/// guest PID (bounded by MAX_PID), without retaining the PTY or scrollback.
final class TerminalSessionRegistry {
    private(set) var live: [Int32: TerminalSession] = [:]
    private var exits: [Int32: Int32] = [:]

    func register(_ session: TerminalSession, pid: Int32) {
        // A short-lived shell can exit before the server handles its creation.
        let exit = session.pendingExit
        exits[pid] = exit
        guard exit == nil else { live[pid] = nil; return }
        live[pid] = session
        session.onExit = { [weak self, weak session] _ in
            guard let self, let session, self.live[pid] === session else { return }
            self.live.removeValue(forKey: pid)
            self.exits[pid] = session.pendingExit
        }
    }

    func contains(_ pid: Int32) -> Bool {
        live[pid] != nil || exits[pid] != nil
    }

    func takeExit(_ pid: Int32) -> Int32? {
        exits.removeValue(forKey: pid)
    }

    func remove(_ pid: Int32) -> TerminalSession? {
        exits[pid] = nil
        return live.removeValue(forKey: pid)
    }

    func removeAll() {
        live.removeAll()
        exits.removeAll()
    }
}
