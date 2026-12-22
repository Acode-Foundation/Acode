package com.foxdebug.acode.browser;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;

import android.content.Context;
import android.os.Environment;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public class DownloadsFileTest {

  private final Context context = RuntimeEnvironment.getApplication();

  @Test
  public void keepsTheRequestedNameInsideDownloads() {
    assertEquals("notes.foo", resolve("notes.foo"));
    assertEquals("_.._evil.txt", resolve("../../evil.txt"));
    assertEquals("a_b.txt", resolve("a\\b.txt"));
    assertEquals("gitignore", resolve(".gitignore"));
    assertFalse(resolve("..").isEmpty());
    assertFalse(resolve("").isEmpty());
  }

  @Test
  public void neverOverwritesAnExistingFile() throws IOException {
    save("report.txt", "first");
    save("report.txt", "second");

    assertArrayEquals("first".getBytes(), read("report.txt"));
    assertArrayEquals("second".getBytes(), read("report (1).txt"));
  }

  @Test
  public void discardRemovesThePartialFile() throws IOException {
    DownloadsFile file = new DownloadsFile(context, "partial.txt", null);
    file.open();
    file.write("partial".getBytes());
    file.discard();

    assertFalse(file.isOpen());
    assertFalse(inDownloads("partial.txt").exists());
  }

  @Test
  public void rejectsWritesBeforeTheUserConfirms() {
    DownloadsFile file = new DownloadsFile(context, "early.txt", null);

    assertThrows(IOException.class, () -> file.write(new byte[1]));
    assertFalse(inDownloads("early.txt").exists());
  }

  private static String resolve(String name) {
    return DownloadsFile.resolveName(name, "text/plain");
  }

  private void save(String name, String content) throws IOException {
    DownloadsFile file = new DownloadsFile(context, name, "text/plain");
    file.open();
    file.write(content.getBytes());
    file.save();
  }

  private static byte[] read(String name) throws IOException {
    return Files.readAllBytes(inDownloads(name).toPath());
  }

  private static File inDownloads(String name) {
    return new File(
      Environment.getExternalStoragePublicDirectory(
        Environment.DIRECTORY_DOWNLOADS
      ),
      name
    );
  }
}
