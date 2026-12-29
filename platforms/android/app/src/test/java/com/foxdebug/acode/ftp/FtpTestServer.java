package com.foxdebug.acode.ftp;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;

/** Minimal FTP server that lists one file and records the commands it gets. */
final class FtpTestServer implements AutoCloseable {

  final List<String> commands = new CopyOnWriteArrayList<>();
  final AtomicInteger logins = new AtomicInteger();
  volatile String listReply = "226 Done";

  private final ServerSocket server;
  private final SSLContext controlTls;
  private final SSLContext dataTls;

  FtpTestServer(SSLContext controlTls, SSLContext dataTls) throws IOException {
    this.controlTls = controlTls;
    this.dataTls = dataTls;
    server = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
    start(this::acceptConnections);
  }

  int port() {
    return server.getLocalPort();
  }

  @Override
  public void close() throws IOException {
    server.close();
  }

  private void acceptConnections() throws IOException {
    while (true) {
      Socket socket = server.accept();
      start(() -> new Session(socket).run());
    }
  }

  private static SSLSocket secure(Socket socket, SSLContext context)
    throws IOException {
    SSLSocket secured = (SSLSocket) context
      .getSocketFactory()
      .createSocket(socket, null, socket.getPort(), true);
    secured.setUseClientMode(false);
    secured.startHandshake();
    return secured;
  }

  private static void start(Task task) {
    Thread thread = new Thread(() -> {
      try {
        task.run();
      } catch (IOException ignored) {
        // The client or the test closed the socket.
      }
    });
    thread.setDaemon(true);
    thread.start();
  }

  private interface Task {
    void run() throws IOException;
  }

  private final class Session {

    private Socket control;
    private ServerSocket passive;

    Session(Socket control) {
      this.control = control;
    }

    void run() throws IOException {
      reply("220 Ready");
      BufferedReader reader = reader();
      String line;
      while ((line = reader.readLine()) != null) {
        commands.add(line);
        switch (line.split(" ")[0]) {
          case "AUTH":
            reply("234 Proceed");
            control = secure(control, controlTls);
            reader = reader();
            break;
          case "USER":
            reply("331 Password");
            break;
          case "PASS":
            logins.incrementAndGet();
            reply("230 Logged in");
            break;
          case "PORT":
          case "EPRT":
            reply("500 Illegal PORT command");
            break;
          case "PASV":
            passive = new ServerSocket(0, 1, server.getInetAddress());
            int port = passive.getLocalPort();
            reply("227 Passive (127,0,0,1," + port / 256 + "," + port % 256 + ")");
            break;
          case "LIST":
            reply("150 Listing");
            reply(sendListing() ? listReply : "522 session reuse required");
            break;
          case "DELE":
            reply("550 Not found");
            break;
          case "SYST":
            reply("215 UNIX Type: L8");
            break;
          default:
            reply("200 OK");
        }
      }
    }

    private boolean sendListing() throws IOException {
      try (ServerSocket listener = passive; Socket plain = listener.accept()) {
        Socket data = dataTls == null ? plain : secure(plain, dataTls);
        if (dataTls != null && dataTls == controlTls && !isResumed(data)) {
          return false;
        }
        data
          .getOutputStream()
          .write(
            "-rw-r--r-- 1 u g 5 Jan 01 2026 hello.txt\r\n".getBytes(
                StandardCharsets.UTF_8
              )
          );
        data.close();
        return true;
      }
    }

    private boolean isResumed(Socket data) {
      return Arrays.equals(
        ((SSLSocket) data).getSession().getId(),
        ((SSLSocket) control).getSession().getId()
      );
    }

    private BufferedReader reader() throws IOException {
      return new BufferedReader(
        new InputStreamReader(control.getInputStream(), StandardCharsets.UTF_8)
      );
    }

    private void reply(String line) throws IOException {
      control
        .getOutputStream()
        .write((line + "\r\n").getBytes(StandardCharsets.UTF_8));
    }
  }
}
