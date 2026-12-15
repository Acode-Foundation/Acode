import WebKit
import XCTest

@MainActor
final class TerminalRestoreTests: BridgeTestCase {
    private enum Session { case reconnects, offline, ended }

    private func reloadTerminal(_ session: Session) async throws -> WKWebView {
        let view = try await editorWebView()
        let scripts = view.configuration.userContentController
        let original = scripts.userScripts
        let saved = try await view.evaluateJavaScript("localStorage.getItem('acodeTerminalSessions')") as? String
        addTeardownBlock { @MainActor in
            scripts.removeAllUserScripts()
            original.forEach(scripts.addUserScript)
            _ = try await view.callAsyncJavaScript("""
                if (saved) localStorage.setItem('acodeTerminalSessions', saved);
                else localStorage.removeItem('acodeTerminalSessions');
                """, arguments: ["saved": saved ?? ""], in: nil, contentWorld: .page)
            try await self.reloadWebView(view)
        }

        scripts.addUserScript(WKUserScript(source: """
            localStorage.setItem('acodeTerminalSessions', JSON.stringify([
                {pid:'317', name:'Work', pinned:false}, {pid:'426', name:'Stale', pinned:false}
            ]));
            document.addEventListener('deviceready', () => {
                window.restoreProbe = {attempts:0, lookups:0, closed:[], httpCloses:0};
                const exec = Bridge.exec, send = Bridge.http.sendRequest, Socket = window.WebSocket;
                Bridge.exec = (success, error, service, action, ...args) => {
                    if (service !== 'Alpine') return exec(success, error, service, action, ...args);
                    if (action === 'getSessionIds') {
                        if (++restoreProbe.lookups > 1) return success(\(session == .ended) ? [] : ['317']);
                        const tabs = JSON.parse(localStorage.getItem('acodeTerminalSessions'));
                        tabs[0].pinned = true;
                        localStorage.setItem('acodeTerminalSessions', JSON.stringify(tabs));
                        return success(['317']);
                    }
                    if (action === 'terminateSession') {
                        restoreProbe.closed.push(args[0][0]);
                        return success();
                    }
                    if (action === 'isAxsRunning') return success(false);
                    if (action === 'isInstalled') return success(true);
                    error?.('Unexpected Alpine action ' + action);
                };
                Bridge.http.sendRequest = (url, options, success, ...args) => {
                    if (!url.includes('/terminals/')) return send(url, options, success, ...args);
                    if (url.endsWith('/terminate')) {
                        restoreProbe.httpCloses++;
                        return args[0]({status:0, error:'Listener down'});
                    }
                    success({status:200, data:'OK'});
                };
                window.WebSocket = class extends EventTarget {
                    constructor(url, ...args) {
                        super();
                        if (!url.includes('/terminals/')) return new Socket(url, ...args);
                        const fail = ++restoreProbe.attempts === 1 || !\(session == .reconnects);
                        queueMicrotask(() => fail ? this.onerror?.({}) : this.onopen?.({}));
                    }
                    send() {}
                    close() {}
                };
            }, {once:true});
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        try await reloadWebView(view)
        _ = try await editorWebView()
        return view
    }

    func testReloadKeepsLiveTabWhenListenerAndFirstAttachAreUnavailable() async throws {
        let view = try await reloadTerminal(.reconnects)
        let restored = try await view.callAsyncJavaScript("""
            const terminal = acode.require('terminal');
            for (let i=0; i<100 && !terminal.get('317')?.component.isConnected; i++)
                await new Promise(resolve => setTimeout(resolve, 50));
            const saved = JSON.parse(localStorage.getItem('acodeTerminalSessions'));
            return terminal.get('317')?.component.isConnected && terminal.get('317').file.pinned
                && !terminal.get('426') && saved.length === 1 && saved[0].pid === '317'
                && saved[0].name === 'Work' && saved[0].pinned
                && restoreProbe.attempts === 2 && restoreProbe.closed.length === 0 && restoreProbe.httpCloses === 0;
            """, arguments: [:], in: nil, contentWorld: .page) as? Bool
        XCTAssertEqual(restored, true)
    }

    func testLiveSessionSurvivesOutageUntilExplicitClose() async throws {
        let view = try await reloadTerminal(.offline)
        let closed = try await view.callAsyncJavaScript("""
            const terminal = acode.require('terminal');
            for (let i=0; i<200 && !terminal.get('317')?.component.disconnected; i++)
                await new Promise(r=>setTimeout(r,50));
            const tab = terminal.get('317');
            if (!tab?.component.disconnected || restoreProbe.closed.length || restoreProbe.httpCloses)
                throw Error('A live session must remain available after reconnect attempts run out');
            if (JSON.parse(localStorage.getItem('acodeTerminalSessions'))[0]?.pid !== '317')
                throw Error('Live tab was removed from storage');
            tab.file._skipTerminalCloseConfirm = true;
            await tab.file.remove(true, {ignorePinned:true});
            return !terminal.get('317') && !JSON.parse(localStorage.getItem('acodeTerminalSessions')).length
                && restoreProbe.httpCloses === 0 && restoreProbe.closed.length === 1 && restoreProbe.closed[0] === '317';
            """, arguments: [:], in: nil, contentWorld: .page) as? Bool
        XCTAssertEqual(closed, true)
    }

    func testSessionRemovedBeforeReattachClosesWithoutTerminatingAgain() async throws {
        let view = try await reloadTerminal(.ended)
        let closed = try await view.callAsyncJavaScript("""
            const terminal = acode.require('terminal');
            for (let i=0; i<200; i++) {
                const tab = terminal.get('317');
                if (restoreProbe.attempts && (!tab || tab.component.disconnected)) break;
                await new Promise(r=>setTimeout(r,50));
            }
            return restoreProbe.lookups === 2 && !terminal.get('317')
                && !JSON.parse(localStorage.getItem('acodeTerminalSessions')).length
                && restoreProbe.closed.length === 0 && restoreProbe.httpCloses === 0;
            """, arguments: [:], in: nil, contentWorld: .page) as? Bool
        XCTAssertEqual(closed, true)
    }
}
