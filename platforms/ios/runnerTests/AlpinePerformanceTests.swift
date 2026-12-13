import Darwin
import WebKit
import XCTest
@testable import runner

@MainActor
final class AlpinePerformanceTests: BridgeTestCase {
    override func setUp() async throws {
        #if targetEnvironment(simulator)
        try XCTSkipUnless(ProcessInfo.processInfo.environment["ACODE_TERMINAL_BENCHMARK"] != nil,
                          "Opt in on a disposable simulator with ACODE_TERMINAL_BENCHMARK")
        try await super.setUp()
        #else
        throw XCTSkip("Terminal benchmarks require a disposable simulator")
        #endif
    }

    func testTerminalPerformance() async throws {
        let webView = try await editorWebView()
        let workloads = try XCTUnwrap(ProcessInfo.processInfo.environment["ACODE_TERMINAL_BENCHMARK"])
        var fixtures = ["terminal-performance"]
        if workloads.hasPrefix("matrix,") { fixtures += ["app-matrix", "app-workloads", "app-opencode", "app-restart"] }
        let script = try fixtures.map { name in
            let fixture = try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "js"))
            return try String(contentsOf: fixture, encoding: .utf8)
        }.joined(separator: "\n")
        defer { logPeakFootprint() }
        let result = try await webView.callAsyncJavaScript(script + #"""

            if (!await Terminal.isInstalled() && !await Terminal.install()) throw new Error(Terminal.lastInstallError);
            const requested = workloads.split(",");
            if (requested[0] === "matrix" && requested[1] === "restart") {
                return JSON.stringify(await benchmarkRestart(requested[2], requested[3]));
            }
            return JSON.stringify(requested[0] === "matrix"
                ? await benchmarkApps(requested.slice(1))
                : await benchmarkTerminal(requested));
            """#, arguments: ["workloads": workloads, "benchmarkPort": TerminalServer.port], in: nil, contentWorld: .page)
        let output = try XCTUnwrap(result as? String)
        print("TERMINAL_BENCHMARK", output)
        if workloads.hasPrefix("matrix,") {
            let reports = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(output.utf8)) as? [[String: Any]])
            for report in reports where report["error"] != nil {
                XCTFail("Terminal benchmark failed: \(report)")
            }
        }
    }

    private func logPeakFootprint() {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout.size(ofValue: info) / MemoryLayout<integer_t>.stride)
        let status = withUnsafeMutablePointer(to: &info) { pointer in
            pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        if status == KERN_SUCCESS {
            print("TERMINAL_PEAK_MIB", info.ledger_phys_footprint_peak >> 20)
        }
    }
}
