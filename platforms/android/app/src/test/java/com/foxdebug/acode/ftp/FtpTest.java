package com.foxdebug.acode.ftp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import com.foxdebug.acode.MainActivity;
import com.foxdebug.acode.runtime.Callback;
import com.foxdebug.acode.runtime.Payload;
import com.foxdebug.acode.runtime.webview.AppWebView;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 29)
public class FtpTest {

  @Test
  public void requestsExplicitTlsBeforeSendingCredentials() throws Exception {
    Thread.UncaughtExceptionHandler previous =
      Thread.getDefaultUncaughtExceptionHandler();
    InetAddress loopback = InetAddress.getByName("127.0.0.1");
    try (
      ActivityController<MainActivity> controller = Robolectric
        .buildActivity(MainActivity.class)
        .setup();
      ServerSocket server = new ServerSocket(0, 1, loopback)
    ) {
      server.setSoTimeout(5000);
      AppWebView view = (AppWebView) controller.get().getContentView().getChildAt(0);
      CountDownLatch finished = new CountDownLatch(1);
      Callback callback = new Callback(1, view) {
        @Override
        public synchronized void sendPayload(Payload payload) {
          finished.countDown();
        }
      };
      JSONArray args = new JSONArray()
        .put(loopback.getHostAddress())
        .put(server.getLocalPort())
        .put("test-user")
        .put("test-password")
        .put("passive")
        .put("ftps")
        .put("utf8");
      new Ftp().connect(args, callback, true);

      try (Socket control = server.accept()) {
        control.setSoTimeout(5000);
        BufferedReader commands = new BufferedReader(
          new InputStreamReader(control.getInputStream(), StandardCharsets.US_ASCII)
        );
        control.getOutputStream().write("220 Ready\r\n".getBytes(StandardCharsets.US_ASCII));
        String firstCommand = commands.readLine();
        control.getOutputStream().write("530 Login refused\r\n".getBytes(StandardCharsets.US_ASCII));
        assertTrue(finished.await(5, TimeUnit.SECONDS));
        assertEquals("AUTH TLS", firstCommand);
      }
    } finally {
      Thread.setDefaultUncaughtExceptionHandler(previous);
    }
  }

  @Test
  public void sharesOneLoginBetweenParallelConnects() throws Exception {
    withService((ftp, view, server) -> {
      List<Result> results = new ArrayList<>();
      for (int index = 0; index < 4; index++) {
        Result result = new Result(view);
        results.add(result);
        ftp.connect(plainProfile(server), result);
      }

      for (Result result : results) {
        assertEquals(Payload.Status.OK.ordinal(), result.await().getStatus());
      }
      assertEquals(1, server.logins.get());
    });
  }

  @Test
  public void keepsUtf8NamesAfterReconnecting() throws Exception {
    withService((ftp, view, server) -> {
      for (int attempt = 0; attempt < 2; attempt++) {
        String id = connect(ftp, view, server);
        Result deleted = new Result(view);
        // The server answers 550, which makes the next connect() reconnect.
        ftp.deleteFile(new JSONArray().put(id).put("/café.txt"), deleted);
        deleted.await();
      }

      assertEquals(2, server.logins.get());
      assertEquals(
        2,
        server.commands.stream().filter("DELE /café.txt"::equals).count()
      );
    });
  }

  @Test
  public void reportsAFailedListingInsteadOfAnEmptyFolder() throws Exception {
    withService((ftp, view, server) -> {
      String id = connect(ftp, view, server);
      server.listReply = "426 Transfer failed";
      Result listed = new Result(view);
      ftp.listDirectory(new JSONArray().put(id).put("/"), listed);

      assertEquals(Payload.Status.ERROR.ordinal(), listed.await().getStatus());
    });
  }

  private interface ServiceTest {
    void run(Ftp ftp, AppWebView view, FtpTestServer server) throws Exception;
  }

  private static final class Result extends Callback {

    private final BlockingQueue<Payload> payloads = new LinkedBlockingQueue<>();

    Result(AppWebView view) {
      super(1, view);
    }

    @Override
    public void sendPayload(Payload payload) {
      payloads.add(payload);
    }

    Payload await() throws InterruptedException {
      Payload payload = payloads.poll(5, TimeUnit.SECONDS);
      assertTrue("No reply from the FTP service", payload != null);
      return payload;
    }
  }

  private static void withService(ServiceTest test) throws Exception {
    Thread.UncaughtExceptionHandler previous =
      Thread.getDefaultUncaughtExceptionHandler();
    try (
      ActivityController<MainActivity> controller = Robolectric
        .buildActivity(MainActivity.class)
        .setup();
      FtpTestServer server = new FtpTestServer(null, null)
    ) {
      test.run(
        new Ftp(),
        (AppWebView) controller.get().getContentView().getChildAt(0),
        server
      );
    } finally {
      Thread.setDefaultUncaughtExceptionHandler(previous);
    }
  }

  private static String connect(Ftp ftp, AppWebView view, FtpTestServer server)
    throws Exception {
    Result connected = new Result(view);
    ftp.connect(plainProfile(server), connected);
    assertEquals(Payload.Status.OK.ordinal(), connected.await().getStatus());
    return ftp.ftpProfiles.keySet().iterator().next();
  }

  private static JSONArray plainProfile(FtpTestServer server) {
    return new JSONArray()
      .put("127.0.0.1")
      .put(server.port())
      .put("user")
      .put("password")
      .put("passive")
      .put("ftp")
      .put("utf8");
  }
}
