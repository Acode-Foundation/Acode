import XCTest
import WebKit
@testable import runner

@MainActor
final class SSHTransferTests: BridgeTestCase {
    func testDroppedTransfersRejectAndAllowCleanReconnect() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let store = SSHProfileStore()
        let (id, profile) = try store.save([NSNull(), "127.0.0.1", fixture["port"]!, "fixture", "password", "fixture-password"], legacy: false)
        defer { try? store.remove(id); try? SecretStore(namespace: "ssh.knownHosts").remove(profile.endpoint) }
        try store.verify(endpoint: profile.endpoint, key: Data(base64Encoded: fixture["hostKey"] as! String)!, algorithm: "ssh-rsa") { _ in true }
        let local = AppFiles.shared.cache.appendingPathComponent("dropped-sftp-" + UUID().uuidString)
        let upload = AppFiles.shared.cache.appendingPathComponent("upload-sftp-" + UUID().uuidString)
        try Data(repeating: 0xA5, count: 8_388_608).write(to: upload)
        defer {
            try? FileManager.default.removeItem(at: local)
            try? FileManager.default.removeItem(at: upload)
        }
        let webView = try await editorWebView()
        let result = try await webView.callAsyncJavaScript("""
            const call=(action,args=[])=>new Promise((resolve,reject)=>Bridge.exec(resolve,error=>reject(Error(action+' '+(args[0]||'')+': '+JSON.stringify(error))),'Sftp',action,args));
            const interrupted=async request=>{
                let timer;
                try {
                    const outcome=await Promise.race([
                        request.then(()=>({success:true}),error=>({error})),
                        new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('Dropped transfer did not settle')),5000);})
                    ]);
                    if(outcome.success || !outcome.error) throw Error('Dropped transfer reported success');
                    if(await call('isConnected')!==0) throw Error('Dropped connection still reported active');
                } finally {clearTimeout(timer);}
            };
            try {
                await call('close');
                await call('connectUsingProfile',[id]);
                await interrupted(call('getFile',['/broken-sftp-download.bin',local]));
                const fs=acode.require('fsOperation');
                const partialDownload=await fs(local).stat();
                await call('connectUsingProfile',[id]);
                await call('getFile',['/target.txt',local]);
                if(await fs(local).readFile('utf-8')!=='target') throw Error('Download retry retained partial data');
                const remote='/broken-sftp-upload/file.bin';
                await call('createFile',[remote,'original']);
                for(const path of [remote,'/upload-dropped-link']){
                    await interrupted(call('putFile',[path,upload]));
                    await call('connectUsingProfile',[id]);
                    await call('getFile',[remote,local]);
                    if(await fs(local).readFile('utf-8')!=='original') throw Error('Dropped upload to '+path+' damaged the remote file');
                }
                await call('getFile',['/target.txt',local]);
                const other='/broken-sftp-upload/other.bin';
                await call('putFile',[other,local]);
                await call('rm',[other,false,false]);
                if((await call('lsDir',['/broken-sftp-upload'])).length!==2) throw Error('Saving another file removed the dropped upload');
                await call('putFile',[remote,local]);
                await call('getFile',[remote,local]);
                if(await fs(local).readFile('utf-8')!=='target') throw Error('Upload retry retained partial data');
                if((await call('lsDir',['/broken-sftp-upload'])).length!==1) throw Error('Upload retry left a temporary file');
                await call('rm',[remote,false,false]);
                return partialDownload.length;
            } catch(error) {throw Error(error?.message || JSON.stringify(error));}
            finally {await call('close');}
            """, arguments: ["id": id, "local": local.absoluteString, "upload": upload.absoluteString], in: nil, contentWorld: .page) as? Int
        let size = try XCTUnwrap(result)
        XCTAssertGreaterThan(size, 0)
        XCTAssertLessThan(size, 8_388_608)
        XCTAssertEqual(try String(contentsOf: local, encoding: .utf8), "target")
    }

    func testUploadsKeepLinksAndPermissions() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let port = fixture["port"] as! Int
        let local = AppFiles.shared.cache.appendingPathComponent("replace-sftp-" + UUID().uuidString)
        try Data("replaced".utf8).write(to: local)
        defer { try? FileManager.default.removeItem(at: local) }
        try await Task.detached {
            let connection = try SSHConnection(cancellation: SSHCancellation())
            let profile = SSHProfile(hostname: "127.0.0.1", port: port, username: "fixture", authType: "password", password: "fixture-password")
            try connection.connect(profile, timeout: 10) { _, _ in }
            let client = try SFTPClient(connection: connection, profileID: "profile-test")
            for (link, target, mode) in [("/upload-link", "/upload-script.sh", UInt(0o755)), ("/upload-readable-link", "/upload-secret", 0o600)] {
                try client.upload(local.absoluteString, to: link)
                let attributes = try client.attributes(target)
                XCTAssertEqual(attributes.permissions & 0o7777, mode)
                XCTAssertEqual(attributes.filesize, 8)
                XCTAssertEqual(try client.stat(link)["isLink"] as? Bool, true)
            }
        }.value
    }

    /// Their hard-linked twins only change when the original file is written in place.
    func testUploadsWriteInPlaceWhenReplacingCouldLoseAccessRules() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let port = fixture["port"] as! Int
        let local = AppFiles.shared.cache.appendingPathComponent("in-place-sftp-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: local) }
        try await Task.detached {
            let profile = SSHProfile(hostname: "127.0.0.1", port: port, username: "fixture", authType: "password", password: "fixture-password")
            for (path, twin) in [("/upload-restricted", "/upload-restricted-twin"), ("/upload-tagged", "/upload-tagged-twin"), ("/upload-busybox", "/upload-busybox-twin"), ("/upload-unlisted", "/upload-unlisted-twin"), ("/upload-refused", "/upload-refused-twin"), ("/upload-relabelled", "/upload-relabelled-twin"), ("/upload-slow", "/upload-slow-twin"), ("/upload-inherited", "/upload-inherited-twin"), ("/upload-attributes", "/upload-attributes-twin"), ("/upload-unchecked", "/upload-unchecked-twin"), ("/upload-fixed/fixed-file", "/fixed-file-twin"), ("/upload-readonly/readonly-file", "/readonly-file-twin"), ("/upload-locked/file", "/file-twin")] {
                let connection = try SSHConnection(cancellation: SSHCancellation())
                try connection.connect(profile, timeout: 10) { _, _ in }
                let client = try SFTPClient(connection: connection, profileID: "profile-test")
                try Data(path.utf8).write(to: local)
                try client.upload(local.absoluteString, to: path)
                try client.download(twin, to: local.absoluteString)
                XCTAssertEqual(try String(contentsOf: local, encoding: .utf8), path)
                XCTAssertFalse(try client.list("/").contains { ($0["name"] as! String).hasPrefix(".acode-") })
            }
        }.value
    }

    func testUploadsWorkInFoldersThatForbidDeleting() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let port = fixture["port"] as! Int
        let local = AppFiles.shared.cache.appendingPathComponent("append-sftp-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: local) }
        try await Task.detached {
            let connection = try SSHConnection(cancellation: SSHCancellation())
            let profile = SSHProfile(hostname: "127.0.0.1", port: port, username: "fixture", authType: "password", password: "fixture-password")
            try connection.connect(profile, timeout: 10) { _, _ in }
            let client = try SFTPClient(connection: connection, profileID: "profile-test")
            for content in ["first", "second"] {
                try Data(content.utf8).write(to: local)
                try client.upload(local.absoluteString, to: "/upload-append/owned-file")
                try client.download("/owned-file-twin", to: local.absoluteString)
                XCTAssertEqual(try String(contentsOf: local, encoding: .utf8), content)
            }
            let left = try client.list("/upload-append").filter { ($0["name"] as! String).hasPrefix(".acode-") }
            XCTAssertEqual(left.count, 1)
            let mode = try client.attributes(XCTUnwrap(left.first?["url"] as? String)).permissions
            XCTAssertEqual(mode & 0o7777, 0o600, "The copy was opened to a group that can't read the original")
        }.value
    }

    func testUploadsLeaveTheOriginalAloneWhenTheDiskIsFull() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let port = fixture["port"] as! Int
        let local = AppFiles.shared.cache.appendingPathComponent("full-sftp-" + UUID().uuidString)
        try Data("replaced".utf8).write(to: local)
        defer { try? FileManager.default.removeItem(at: local) }
        try await Task.detached {
            let connection = try SSHConnection(cancellation: SSHCancellation())
            let profile = SSHProfile(hostname: "127.0.0.1", port: port, username: "fixture", authType: "password", password: "fixture-password")
            try connection.connect(profile, timeout: 10) { _, _ in }
            let client = try SFTPClient(connection: connection, profileID: "profile-test")
            XCTAssertThrowsError(try client.upload(local.absoluteString, to: "/upload-full/full-file"))
            try client.download("/upload-full/full-file", to: local.absoluteString)
            XCTAssertEqual(try String(contentsOf: local, encoding: .utf8), "original")
        }.value
    }

    func testCommandsThatTakeTooLongDoNotKeepChannels() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let port = fixture["port"] as! Int
        try await Task.detached {
            let connection = try SSHConnection(cancellation: SSHCancellation())
            let profile = SSHProfile(hostname: "127.0.0.1", port: port, username: "fixture", authType: "password", password: "fixture-password")
            try connection.connect(profile, timeout: 10) { _, _ in }
            for _ in 0..<4 {
                XCTAssertEqual(try SSHChannel(connection: connection).output(of: "ls -ldn -- '/upload-slow'", timeout: 0.5), "")
            }
            XCTAssertLessThan(connection.closingChannels.count, 2)
            XCTAssertThrowsError(try SSHChannel(connection: connection).output(of: "ls -ldn -- '/upload-refused'", timeout: 5))
            XCTAssertTrue(try SSHChannel(connection: connection).output(of: "ls -ldn -- '/upload-tagged'", timeout: 5).contains("@"))
            XCTAssertTrue(connection.isConnected)
        }.value
    }

    func testCommandsWaitForTheServerToCloseTheirChannel() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let port = fixture["port"] as! Int
        try await Task.detached {
            let connection = try SSHConnection(cancellation: SSHCancellation())
            let profile = SSHProfile(hostname: "127.0.0.1", port: port, username: "fixture", authType: "password", password: "fixture-password")
            try connection.connect(profile, timeout: 10) { _, _ in }
            XCTAssertTrue(try SSHChannel(connection: connection).output(of: "ls -ldn -- '/upload-lingering'", timeout: 5).contains("coreutils"))
            XCTAssertTrue(connection.closingChannels.isEmpty)
        }.value
    }

    func testUploadsReplaceFilesWithTheSameSecurityLabel() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let port = fixture["port"] as! Int
        let local = AppFiles.shared.cache.appendingPathComponent("labelled-sftp-" + UUID().uuidString)
        try Data("replaced".utf8).write(to: local)
        defer { try? FileManager.default.removeItem(at: local) }
        try await Task.detached {
            let connection = try SSHConnection(cancellation: SSHCancellation())
            let profile = SSHProfile(hostname: "127.0.0.1", port: port, username: "fixture", authType: "password", password: "fixture-password")
            try connection.connect(profile, timeout: 10) { _, _ in }
            let client = try SFTPClient(connection: connection, profileID: "profile-test")
            try client.upload(local.absoluteString, to: "/upload-labelled")
            for (path, content) in [("/upload-labelled", "replaced"), ("/upload-labelled-twin", "original")] {
                try client.download(path, to: local.absoluteString)
                XCTAssertEqual(try String(contentsOf: local, encoding: .utf8), content)
            }
        }.value
    }

    func testUnreadableLocalFilesLeaveTheRemoteFileAlone() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let port = fixture["port"] as! Int
        let local = AppFiles.shared.cache.appendingPathComponent("unreadable-sftp-" + UUID().uuidString)
        try Data("unreadable".utf8).write(to: local)
        try FileManager.default.setAttributes([.posixPermissions: 0], ofItemAtPath: local.path)
        defer { try? FileManager.default.removeItem(at: local) }
        try await Task.detached {
            let connection = try SSHConnection(cancellation: SSHCancellation())
            let profile = SSHProfile(hostname: "127.0.0.1", port: port, username: "fixture", authType: "password", password: "fixture-password")
            try connection.connect(profile, timeout: 10) { _, _ in }
            let client = try SFTPClient(connection: connection, profileID: "profile-test")
            for path in ["/upload-restricted", "/upload-script.sh"] {
                let size = try client.attributes(path).filesize
                XCTAssertThrowsError(try client.upload(local.absoluteString, to: path))
                XCTAssertGreaterThan(size, 0)
                XCTAssertEqual(try client.attributes(path).filesize, size, path)
            }
            XCTAssertFalse(try client.list("/").contains { ($0["name"] as! String).hasPrefix(".acode-") })
        }.value
    }

    func testClosingDuringDownloadSettlesTheTransferAndAllowsReconnect() async throws {
        let fixture = try await SSHTestFixture.configuration()
        let store = SSHProfileStore()
        let (id, profile) = try store.save([NSNull(), "127.0.0.1", fixture["port"]!, "fixture", "password", "fixture-password"], legacy: false)
        defer { try? store.remove(id); try? SecretStore(namespace: "ssh.knownHosts").remove(profile.endpoint) }
        try store.verify(endpoint: profile.endpoint, key: Data(base64Encoded: fixture["hostKey"] as! String)!, algorithm: "ssh-rsa") { _ in true }
        let local = AppFiles.shared.cache.appendingPathComponent("interrupted-sftp-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: local) }
        let webView = try await appWebView()
        addTeardownBlock { @MainActor in
            _ = try? await webView.callAsyncJavaScript("""
                await new Promise(resolve=>Bridge.exec(resolve,resolve,'Sftp','close',[]));
                delete window.interruptedTransfer;
                """, arguments: [:], in: nil, contentWorld: .page)
        }
        _ = try await webView.callAsyncJavaScript("""
            const call=(action,args=[])=>new Promise((resolve,reject)=>Bridge.exec(resolve,reject,'Sftp',action,args));
            await call('close');
            await call('connectUsingProfile',[id]);
            window.interruptedTransfer=call('getFile',['/slow-transfer.bin',uri]).then(()=>({success:true}),error=>({error}));
            return true;
            """, arguments: ["id": id, "uri": local.absoluteString], in: nil, contentWorld: .page)
        var length: UInt64 = 0
        for _ in 0..<100 {
            length = (try? FileManager.default.attributesOfItem(atPath: local.path)[.size] as? NSNumber)?.uint64Value ?? 0
            if length > 0 { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTAssertGreaterThan(length, 0)
        XCTAssertLessThan(length, 8_388_608)
        let result = try await webView.callAsyncJavaScript("""
            const call=(action,args=[])=>new Promise((resolve,reject)=>Bridge.exec(resolve,reject,'Sftp',action,args));
            let timer;
            try {
                const stopped=await Promise.race([
                    Promise.all([call('close'),window.interruptedTransfer]),
                    new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('Transfer did not stop after close')),5000);})
                ]);
                if(stopped[1].error?.code!=='SFTP_CONNECT_CANCELLED')throw Error('Interrupted transfer did not report cancellation: '+JSON.stringify(stopped[1]));
                if(await call('isConnected')!==0)throw Error('Closed connection still reported active');
                await call('connectUsingProfile',[id]);
                if(await call('isConnected')!==id)throw Error('Reconnect failed');
                await call('getFile',['/target.txt',uri]);
                return true;
            } finally {clearTimeout(timer);delete window.interruptedTransfer;}
            """, arguments: ["id": id, "uri": local.absoluteString], in: nil, contentWorld: .page) as? Bool
        XCTAssertEqual(result, true)
        XCTAssertEqual(try String(contentsOf: local, encoding: .utf8), "target")
    }
}
