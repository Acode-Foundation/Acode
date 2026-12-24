import WebKit
import XCTest
@testable import runner

@MainActor
final class WebTerminalTests: BridgeTestCase {
    func testOfflineShellAndProjectRoundTrip() async throws {
        let webView = try await editorWebView()
        let port = Int.random(in: 22000...39000)
        let result = try await webView.callAsyncJavaScript(#"""
            if (!await Terminal.isInstalled() && !await Terminal.install()) throw new Error(Terminal.lastInstallError);
            const manager = acode.require("terminal");
            const folder = (await Executor.execute("mktemp -d /public/web-test.XXXXXX", true)).trim();
            if (!/^\/public\/web-test\.[a-zA-Z0-9]{6}$/.test(folder)) throw new Error("Invalid test directory");
            let session;
            try {
                session = await manager.createServer({name:"Terminal test"});
                const term = session.component.terminal;
                const buffer = () => {
                    const b = term.buffer.active;
                    return Array.from({length:b.length}, (_,i) => b.getLine(i)?.translateToString(true)).join("\n");
                };
                const expect = async (text, input) => {
                    if (input) term.input(input);
                    const deadline = performance.now()+25000;
                    while (!buffer().includes(text)) {
                        if (performance.now() > deadline) throw new Error("Missing " + text + " in " + buffer().slice(-1400));
                        await new Promise(resolve => setTimeout(resolve, 50));
                    }
                };
                await expect("root@localhost");
                await expect("/tmp/acode-web.", "which node\r");
                await expect("engine=wasm32", `cd ${folder}; printf 'engine=%s\\n' "$(node -p process.arch)"\r`);
                await expect("go-threads=unset", `printf 'go-threads=%s\\n' "$(node -p 'process.env.GOMAXPROCS || "unset"')"\r`);
                await expect("npm=10.9.1", `printf 'npm=%s\\n' "$(npm --version)"\r`);
                await expect("npx=10.9.1", `printf 'npx=%s\\n' "$(npx --version)"\r`);
                await expect("file=42", `echo 6 > input; NUM=7 node -e 'const fs=require("fs");fs.writeFileSync("output",String(fs.readFileSync("input")*process.env.NUM))' && printf 'file=%s\\n' "$(cat output)"\r`);
                await expect("pipe=HELLO", `printf hello | node -e 'process.stdin.on("data",d=>console.log("pipe="+d))' | tr a-z A-Z | sed s/PIPE/pipe/\r`);
                // Large stdin and output at once must not stall the client's shared socket.
                await expect("duplex=2097152", `printf 'duplex=%s\\n' "$(yes | head -c 2097152 | node -e 'process.stdin.pipe(process.stdout)' | wc -c | tr -d ' ')"\r`);
                await expect("empty-0", `mkdir -p empty && node -e 'require("fs").readdirSync("empty")' && echo empty-$?\r`);
                await expect("gone-0", `mkdir -p dist/sub && node -e 'require("fs").rmSync("dist",{recursive:true})' && test ! -e dist && node -e 'process.exit(+require("fs").existsSync("dist"))' && echo gone-$?\r`);
                await expect("bytes=16387", `printf 'bytes=%s\\n' "$(node -e 'process.stdout.write("a".repeat(16383)+String.fromCodePoint(128512))' | wc -c | tr -d ' ')"\r`);
                // Hold a pipe shut long enough to fill the output window, then check both streams.
                await expect("drained=1048576", `printf 'drained=%s\\n' "$(node -e 'for(let i=0;i<32;i++){process.stdout.write("x".repeat(16384));process.stderr.write("y".repeat(16384))}' 2>&1 | { sleep 1; wc -c; } | tr -d ' ')"\r`);
                await expect("ready-42", `node -e 'process.stdin.once("data",d=>{console.log("input-"+Number(d)*7);process.exit()});console.log("ready-"+42)' && echo stdin-done-$?\r`);
                await expect("stdin-done-0", "6\r");
                await expect("input-42");
                await expect("rc=7", "node -e 'process.exit(7)'; echo rc=$?\r");
                await expect("started-42", `node -e 'console.log("started-"+42); setInterval(()=>{},1000)'\r`);
                term.input("\x03");
                await new Promise(resolve => setTimeout(resolve, 250));
                await expect("int=130", "echo int=$?\r");
                await expect("bound-" + port, `node -e 'const fs=require("fs");require("http").createServer((req,res)=>res.end("<title>answer-"+fs.readFileSync("output")+"</title>")).listen(${port},"127.0.0.1",()=>console.log("bound-"+${port}))' &\r`);
                return { id: session.id, folder };
            } catch (error) {
                if (session) await manager.close(session.id);
                await Executor.execute("rm -rf " + folder, true);
                throw error;
            }
            """#, arguments: ["port": port], in: nil, contentWorld: .page)
        let session = try XCTUnwrap(result as? [String: Any])
        let url = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/"))
        let preview = PreviewViewController(url: url, theme: [:], console: false, ephemeral: true)
        preview.loadViewIfNeeded()
        for _ in 0..<100 where preview.webView.title != "answer-42" {
            try await Task.sleep(for: .milliseconds(100))
        }
        XCTAssertEqual(preview.webView.title, "answer-42")
        // Change the source outside the running VM, as the editor does on save.
        _ = try await webView.callAsyncJavaScript("await Executor.execute('printf 84 > ' + folder + '/output', true);",
                                                  arguments: session, in: nil, contentWorld: .page)
        for _ in 0..<10 where preview.webView.title != "answer-84" {
            preview.webView.reload()
            try await Task.sleep(for: .milliseconds(400))
        }
        XCTAssertEqual(preview.webView.title, "answer-84")
        _ = try await webView.callAsyncJavaScript("""
            await acode.require("terminal").close(id);
            await Executor.execute("rm -rf " + folder, true);
            """, arguments: session, in: nil, contentWorld: .page)
    }
}
