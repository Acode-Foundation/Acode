"""Loopback-only SSH/SFTP fixture; never executes commands on the host machine."""
import io
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from ftp_fixture import FTPFixture
from sftp_transfer import BrokenTransferHandle

import paramiko
from paramiko.sftp import CMD_EXTENDED, CMD_EXTENDED_REPLY, CMD_INIT, CMD_VERSION
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ed25519


class FileHandle(paramiko.SFTPHandle):
    def stat(self):
        return paramiko.SFTPAttributes.from_stat(os.fstat(self.readfile.fileno()))

    def chattr(self, attr):
        # OpenSSH applies the mode first, even if it then refuses the owner.
        if attr._flags & attr.FLAG_PERMISSIONS:
            os.fchmod(self.readfile.fileno(), attr.st_mode)
        return paramiko.SFTP_PERMISSION_DENIED if attr._flags & attr.FLAG_UIDGID else paramiko.SFTP_OK


class SlowReadHandle(FileHandle):
    def read(self, offset, length):
        time.sleep(0.05)
        return super().read(offset, length)


class Subsystem(paramiko.SFTPServer):
    """Announces posix-rename as OpenSSH does; Paramiko supports it silently. Adds statvfs."""

    def _send_server_version(self):
        kind, data = self._read_packet()
        if kind != CMD_INIT:
            raise paramiko.SFTPError("Incompatible sftp protocol")
        message = paramiko.Message()
        message.add_int(3)
        message.add("posix-rename@openssh.com", "1")
        self._send_packet(CMD_VERSION, message)
        return int.from_bytes(data[:4], "big")

    def _process(self, kind, request, message):
        start = message.packet.tell()
        if kind != CMD_EXTENDED or message.get_text() != "statvfs@openssh.com":
            message.packet.seek(start)
            return super()._process(kind, request, message)
        reply = paramiko.Message()
        reply.add_int(request)
        flags = 1 if message.get_text().startswith("/upload-readonly") else 0
        for value in [4096, 4096, 100, 0, 0, 100, 0, 0, 1, flags, 255]:
            reply.add_int64(value)
        self._send_packet(CMD_EXTENDED_REPLY, reply)


class Files(paramiko.SFTPServerInterface):
    root = None

    def __init__(self, server, *args, **kwargs):
        super().__init__(server, *args, **kwargs)
        self.transport = server.transport

    def local(self, path):
        destination = self.root / path.lstrip("/")
        if not destination.resolve().is_relative_to(self.root):
            raise PermissionError("Outside fixture")
        return destination

    def list_folder(self, path):
        try:
            entries = []
            for item in self.local(path).iterdir():
                entry = paramiko.SFTPAttributes.from_stat(item.lstat())
                entry.filename = item.name
                entries.append(entry)
            return entries
        except OSError as error:
            return paramiko.SFTPServer.convert_errno(error.errno or 13)

    def stat(self, path):
        return self.attributes(path, True)

    def lstat(self, path):
        return self.attributes(path, False)

    def attributes(self, path, follow):
        if path == "/denied":
            return paramiko.SFTP_PERMISSION_DENIED
        try:
            item = self.local(path)
            attributes = paramiko.SFTPAttributes.from_stat(item.stat() if follow else item.lstat())
            if path == "/upload-append/owned-file":
                attributes.st_uid += 1
            return attributes
        except OSError as error:
            return paramiko.SFTPServer.convert_errno(error.errno or 13)

    def open(self, path, flags, attr):
        # Folders such as /proc/sys report new files as missing.
        if path.startswith("/upload-fixed/") and flags & os.O_EXCL:
            return paramiko.SFTP_NO_SUCH_FILE
        # OpenSSH has no status of its own for a read-only file system or a full disk.
        if path.startswith(("/upload-readonly/", "/upload-full/")) and flags & os.O_EXCL:
            return paramiko.SFTP_FAILURE
        try:
            descriptor = os.open(self.local(path), flags, attr.st_mode or 0o644)
            mode = "r+b" if flags & os.O_RDWR else "wb" if flags & os.O_WRONLY else "rb"
            stream = os.fdopen(descriptor, mode)
            handle = SlowReadHandle(flags) if path == "/slow-transfer.bin" else FileHandle(flags)
            if path == "/broken-sftp-download.bin" or (
                path.startswith("/broken-sftp-upload/") and flags & (os.O_WRONLY | os.O_RDWR)
            ):
                handle = BrokenTransferHandle(flags, self.transport.close)
            handle.readfile = stream
            handle.writefile = stream
            return handle
        except OSError as error:
            return paramiko.SFTPServer.convert_errno(error.errno or 13)

    def mkdir(self, path, attr):
        return self.perform(lambda: self.local(path).mkdir())

    def rmdir(self, path):
        return self.perform(lambda: self.local(path).rmdir())

    def remove(self, path):
        return self.perform(lambda: self.local(path).unlink(), path)

    def rename(self, source, target):
        return self.perform(lambda: self.local(source).rename(self.local(target)))

    def posix_rename(self, source, target):
        return self.perform(lambda: self.local(source).replace(self.local(target)), source)

    def chattr(self, path, attr):
        return self.perform(lambda: paramiko.SFTPServer.set_file_attr(self.local(path), attr))

    def canonicalize(self, path):
        return "/" + str(self.local(path).resolve().relative_to(self.root)).removeprefix(".")

    def readlink(self, path):
        return os.readlink(self.local(path))

    def perform(self, operation, removed=""):
        # Files in an append-only folder can't be removed or renamed.
        if removed.startswith("/upload-append/"):
            return paramiko.SFTP_PERMISSION_DENIED
        try:
            operation()
            return paramiko.SFTP_OK
        except OSError as error:
            return paramiko.SFTPServer.convert_errno(error.errno or 13)


class Server(paramiko.ServerInterface):
    def check_auth_password(self, username, password):
        return paramiko.AUTH_SUCCESSFUL if (username, password) == ("fixture", "fixture-password") else paramiko.AUTH_FAILED

    def check_auth_publickey(self, username, key):
        return paramiko.AUTH_SUCCESSFUL if username == "fixture" and key in user_keys else paramiko.AUTH_FAILED

    def get_allowed_auths(self, username):
        return "password,publickey"

    def check_channel_request(self, kind, channel_id):
        return paramiko.OPEN_SUCCEEDED if kind == "session" else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

    def check_channel_pty_request(self, channel, term, width, height, pixelwidth, pixelheight, modes):
        self.dimensions = (width, height)
        return True

    def check_channel_window_change_request(self, channel, width, height, pixelwidth, pixelheight):
        self.dimensions = (width, height)
        return True

    def check_channel_shell_request(self, channel):
        threading.Thread(target=self.shell, args=(channel,), daemon=True).start()
        return True

    def check_channel_exec_request(self, channel, command):
        if b"/upload-refused'" in command:
            return False
        # Paramiko confirms the command after this returns, and output must not come before that.
        execution = threading.Timer(0.05, self.execute, args=(channel, command))
        execution.daemon = True
        execution.start()
        return True

    def shell(self, channel):
        try:
            channel.sendall("ready ✓\r\n".encode())
            pending = b""
            while data := channel.recv(32768):
                pending += data
                while b"\n" in pending:
                    line, pending = pending.split(b"\n", 1)
                    if line == b"size":
                        channel.sendall(f"size:{self.dimensions[0]}x{self.dimensions[1]}\r\n".encode())
                    elif line == b"exit":
                        channel.send_exit_status(7)
                        return
                    else:
                        channel.sendall(line + b"\n")
        finally:
            channel.close()

    def execute(self, channel, command):
        try:
            if command.startswith(b"ls -ldn "):
                if b"/upload-unlisted'" in command:
                    return
                markers = {b"/upload-restricted'": "+", b"/upload-tagged'": "@", b"/upload-relabelled'": ".", b"/upload-labelled'": "."}
                marker = next((markers[path] for path in markers if path in command), "")
                inherited = "+" if b"/upload-inherited'" in command else marker
                version = "Linux" if b"/upload-busybox'" in command else "ls (GNU coreutils) 9.4"
                listed = [f"-rw-r--r--{shown} 1 1000 1000 8 Jan  1 00:00 file\n" for shown in (marker, inherited)]
                channel.sendall("".join([*listed, version, "\n"]).encode())
                if b"/upload-slow'" in command:
                    time.sleep(15)
                channel.send_exit_status(0)
                if b"/upload-lingering'" in command:
                    channel.shutdown_write()
                    time.sleep(0.3)
                return
            if command.startswith(b"getfattr "):
                if b"/upload-unchecked'" in command:
                    channel.sendall_stderr(b"sh: 1: getfattr: not found\nsh: 1: python3: not found\n")
                    channel.send_exit_status(127)
                    return
                attribute = "user.DOSATTRIB\n" if b"/upload-attributes'" in command else ""
                channel.sendall(f"# file: file\nsecurity.selinux\n{attribute}\nchecked\n".encode())
                channel.send_exit_status(0)
                return
            if command.startswith(b"ls -dZ "):
                kind = "shadow_t" if b"/upload-relabelled'" in command else "etc_t"
                channel.sendall(f"system_u:object_r:{kind}:s0 file\n".encode())
                channel.send_exit_status(0)
                return
            if command == b"quiet":
                time.sleep(1.2)
            channel.sendall(("Acode ✓ 日本語\n" * 9000 if command == b"large" else "stdout ✓\n").encode())
            channel.sendall_stderr(b"stderr\n")
            channel.send_exit_status(17)
        finally:
            channel.close()


class Configuration(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps(config).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def accept_connections(listener, silent=False):
    while True:
        try:
            connection, address = listener.accept()
        except OSError:
            return
        if silent:
            connections.append(connection)
            continue
        transport = paramiko.Transport(connection)
        connections.append(transport)
        transport.add_server_key(host_key)
        transport.set_subsystem_handler("sftp", Subsystem, Files)
        try:
            server = Server()
            server.transport = transport
            transport.start_server(server=server)
        except (EOFError, paramiko.SSHException):
            transport.close()


def listen():
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen()
    return listener


if __name__ == "__main__":
    host_key = paramiko.RSAKey.generate(2048)
    user_key = paramiko.RSAKey.generate(2048)
    ed_key = ed25519.Ed25519PrivateKey.generate().private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.OpenSSH, serialization.BestAvailableEncryption(b"fixture-passphrase")).decode()
    user_keys = [user_key, paramiko.Ed25519Key.from_private_key(io.StringIO(ed_key), password="fixture-passphrase")]
    pem = io.StringIO()
    user_key.write_private_key(pem, password="fixture-passphrase")
    ssh, silent = listen(), listen()
    connections = []
    config = {"port": ssh.getsockname()[1], "silentPort": silent.getsockname()[1], "hostKey": host_key.get_base64(), "privateKey": pem.getvalue(), "ed25519Key": ed_key}
    with tempfile.TemporaryDirectory(prefix="acode-ssh-fixture-") as directory:
        Files.root = Path(directory).resolve()
        (Files.root / "target.txt").write_text("target")
        (Files.root / "slow-transfer.bin").write_bytes(bytes(range(256)) * 32768)
        (Files.root / "broken-sftp-download.bin").write_bytes(bytes(range(256)) * 32768)
        (Files.root / "broken-sftp-upload").mkdir()
        for link, name, mode in [("upload-link", "upload-script.sh", 0o755), ("upload-readable-link", "upload-secret", 0o600)]:
            (Files.root / name).write_text("original")
            (Files.root / name).chmod(mode)
            (Files.root / link).symlink_to(name)
        (Files.root / "upload-dropped-link").symlink_to("broken-sftp-upload/file.bin")
        for name in ["upload-restricted", "upload-tagged", "upload-busybox", "upload-unlisted", "upload-refused", "upload-relabelled", "upload-labelled", "upload-slow", "upload-inherited", "upload-attributes", "upload-unchecked", "upload-fixed/fixed-file", "upload-readonly/readonly-file", "upload-full/full-file", "upload-append/owned-file", "upload-locked/file"]:
            (Files.root / name).parent.mkdir(exist_ok=True)
            (Files.root / name).write_text("original")
            os.link(Files.root / name, Files.root / (Path(name).name + "-twin"))
        (Files.root / "upload-append/owned-file").chmod(0o660)
        (Files.root / "upload-locked").chmod(0o555)
        (Files.root / "relative-link").symlink_to("target.txt")
        (Files.root / "broken-link").symlink_to("missing.txt")
        ftp = FTPFixture(Files.root)
        config.update(ftp.config)
        http = ThreadingHTTPServer(("127.0.0.1", 22199), Configuration)
        for target, arguments in [(accept_connections, (ssh,)), (accept_connections, (silent, True)), (http.serve_forever, ())]:
            threading.Thread(target=target, args=arguments, daemon=True).start()
        try:
            if len(sys.argv) > 2 and sys.argv[1] == "--":
                result = subprocess.run(sys.argv[2:])
                sys.exit(result.returncode)
            print("SSH fixture ready on 127.0.0.1:22199", flush=True)
            threading.Event().wait()
        finally:
            ftp.close()
            for connection in connections:
                connection.close()
            http.shutdown()
            http.server_close()
            ssh.close()
            silent.close()
