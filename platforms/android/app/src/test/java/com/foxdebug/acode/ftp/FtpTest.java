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
import java.util.concurrent.CountDownLatch;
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
}
