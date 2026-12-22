package com.foxdebug.acode.browser;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import androidx.annotation.RequiresApi;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import org.apache.commons.io.FilenameUtils;

/** A file in the public Downloads directory that only appears once saved. */
class DownloadsFile {

  private static final String DEFAULT_MIME_TYPE = "application/octet-stream";

  final String name;
  private final Context context;
  private OutputStream output;
  private Uri uri;
  private File file;

  DownloadsFile(Context context, String requestedName, String mimeType) {
    this.context = context.getApplicationContext();
    this.name = resolveName(requestedName, mimeType);
  }

  synchronized void open() throws IOException {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      openInMediaStore();
    } else {
      openInDirectory();
    }
  }

  synchronized boolean isOpen() {
    return output != null;
  }

  synchronized void write(byte[] bytes) throws IOException {
    if (output == null) throw new IOException("File is not open");
    output.write(bytes);
  }

  synchronized void save() throws IOException {
    if (output == null) throw new IOException("File is not open");
    output.close();
    output = null;

    if (uri != null) {
      ContentValues values = new ContentValues();
      values.put(MediaStore.MediaColumns.IS_PENDING, 0);
      context.getContentResolver().update(uri, values, null, null);
    } else {
      MediaScannerConnection.scanFile(
        context,
        new String[] { file.getPath() },
        null,
        null
      );
    }
  }

  synchronized void discard() {
    try {
      if (output != null) output.close();
    } catch (IOException ignored) {
      // The partial file is deleted below.
    }
    output = null;
    if (uri != null) context.getContentResolver().delete(uri, null, null);
    if (file != null) file.delete();
  }

  static String resolveName(String requestedName, String mimeType) {
    String safeName = requestedName
      .replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_")
      .replaceFirst("^[.\\s]+", "")
      .trim();
    return safeName.isEmpty()
      ? URLUtil.guessFileName("", null, mimeType)
      : safeName;
  }

  @RequiresApi(Build.VERSION_CODES.Q)
  private void openInMediaStore() throws IOException {
    ContentResolver resolver = context.getContentResolver();
    ContentValues values = new ContentValues();
    values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
    values.put(MediaStore.MediaColumns.MIME_TYPE, mimeTypeFromName());
    values.put(MediaStore.MediaColumns.IS_PENDING, 1);

    uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
    if (uri == null) throw new IOException("Cannot create " + name);
    output = resolver.openOutputStream(uri);
    if (output == null) throw new IOException("Cannot open " + name);
  }

  private void openInDirectory() throws IOException {
    File directory = Environment.getExternalStoragePublicDirectory(
      Environment.DIRECTORY_DOWNLOADS
    );
    directory.mkdirs();

    String extension = FilenameUtils.getExtension(name);
    String suffix = extension.isEmpty() ? "" : "." + extension;
    String baseName = FilenameUtils.removeExtension(name);
    File target = new File(directory, name);
    for (int copy = 1; !target.createNewFile(); copy++) {
      target = new File(directory, baseName + " (" + copy + ")" + suffix);
    }

    file = target;
    output = new FileOutputStream(target);
  }

  // MediaStore appends another extension when the type does not match the name.
  private String mimeTypeFromName() {
    String extension = FilenameUtils.getExtension(name).toLowerCase();
    String type = MimeTypeMap
      .getSingleton()
      .getMimeTypeFromExtension(extension);
    return type != null ? type : DEFAULT_MIME_TYPE;
  }
}
