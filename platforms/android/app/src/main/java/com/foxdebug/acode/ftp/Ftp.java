package com.foxdebug.acode.ftp;

import android.app.Activity;
import android.content.Context;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.SecurityException;
import java.lang.reflect.Method;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import javax.net.ssl.SSLContext;

import org.apache.commons.net.ftp.*;
import org.apache.commons.net.ftp.parser.ParserInitializationException;

import com.foxdebug.acode.runtime.BridgeContext;
import com.foxdebug.acode.runtime.Callback;
import com.foxdebug.acode.runtime.RuntimeBaseApplication;
import com.foxdebug.acode.runtime.Service;
import org.json.JSONArray;
import org.json.JSONObject;

import kotlinx.coroutines.GlobalScope;

public class Ftp extends Service {

  private static final int LOGIN_TIMEOUT_MS = 60000;
  private static final Duration DATA_TIMEOUT = Duration.ofSeconds(30);

  final Map<String, FTPClient> ftpProfiles = new ConcurrentHashMap<>();
  private final Map<String, Object> connectionLocks = new ConcurrentHashMap<>();
  Context context;
  Activity activity;
  String connectionID;

  public void initialize(BridgeContext bridgeContext) {
    super.initialize(bridgeContext);
    context = bridgeContext.getWebActivity();
    activity = bridgeContext.getWebActivity();
  }

  public boolean execute(
    String action,
    JSONArray args,
    Callback callback
  ) {
    try {
      Method method =
        this.getClass()
          .getDeclaredMethod(action, JSONArray.class, Callback.class);
      if (method != null) {
        method.invoke(this, args, callback);
        return true;
      }
      return false;
    } catch (NoSuchMethodException e) {
      callback.error(e.getMessage());
      return false;
    } catch (SecurityException e) {
      callback.error(e.getMessage());
      return false;
    } catch (Exception e) {
      callback.error(e.getMessage());
      return false;
    }
  }

  public void connect(JSONArray args, Callback callback) {
    connect(args, callback, false);
  }

  public void connect(
    JSONArray args,
    Callback callback,
    boolean isRetry
  ) {
    int port = args.optInt(1);
    String host = args.optString(0);
    String username = args.optString(2);
    String password = args.optString(3);
    boolean active = "active".equals(args.optString(4));
    boolean secure = "ftps".equals(args.optString(5));
    String ftpId = getFtpId(host, port, username, active, secure);

    connectionQueue(ftpId)
      .execute(
        new Runnable() {
          public void run() {
            int reply;
            FTPClient ftp = null;

            try {
              ftp = ftpProfiles.get(ftpId);
              if (ftp != null) {
                reply = ftp.getReplyCode();
                if (
                  secure == (ftp instanceof FTPSClient) &&
                  ftp.isConnected() &&
                  FTPReply.isPositiveCompletion(reply)
                ) {
                  // test if connection is still valid
                  ftp.sendNoOp();
                  Log.d("FTP", "FTPClient (" + ftpId + ") is connected");
                  callback.success(ftpId);
                  return;
                }
                Log.d("FTP", "FTPClient (" + ftpId + ") is not connected");
                ftp.disconnect();
                ftpProfiles.remove(ftpId, ftp);
                Log.d("FTP", "FTPClient (" + ftpId + ") disconnecting...");
              }

              ftp = secure
                ? new ProtectedFtpClient(SSLContext.getDefault())
                : new PlainFtpClient();
              ftp.setControlEncoding(StandardCharsets.UTF_8);
              ftp.setDataTimeout(DATA_TIMEOUT);
              Log.d("FTP", "FTPClient (" + ftpId + ") connecting...");
              ftp.connect(host, port);
              ftp.setSoTimeout(LOGIN_TIMEOUT_MS);
              ftp.setControlKeepAliveTimeout(300);
              if (active) {
                Log.d("FTP", "Entering Local Active mode");
                ftp.enterLocalActiveMode();
              } else {
                Log.d("FTP", "Entering Passive Active mode");
                ftp.enterLocalPassiveMode();
              }

              Log.d("FTP", "FTPClient (" + ftpId + ") logging in...");
              ftp.login(username, password);

              reply = ftp.getReplyCode();
              if (!FTPReply.isPositiveCompletion(reply)) {
                ftp.disconnect();
                Log.d(
                  "FTP",
                  "FTPClient (" + ftpId + ") server refused connection."
                );
                callback.error("FTP server refused connection.");
                return;
              }

              if (ftp instanceof ProtectedFtpClient protectedFtp) {
                protectedFtp.protectDataConnections();
              }

              ftp.setSoTimeout(0);
              ftp.setListHiddenFiles(true);
              ftpProfiles.put(ftpId, ftp);
              Log.d("FTP", "FTPClient (" + ftpId + ") connected");
              callback.success(ftpId);
            } catch (Exception e) {
              Log.e("FTP", "FTPClient (" + ftpId + ")", e);

              if (ftp != null) {
                ftpProfiles.remove(ftpId, ftp);
                try {
                  ftp.disconnect();
                } catch (IOException disconnectError) {
                  Log.e("FTP", "FTPClient (" + ftpId + ")", disconnectError);
                }
              }

              if (!isRetry) {
                connect(args, callback, true);
                return;
              }

              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  private static String getBaseName(String path) {
    int lastSepIndex = path.lastIndexOf('/');
    if (lastSepIndex == path.length() - 1) {
      return getBaseName(path.substring(0, lastSepIndex));
    }

    return path.substring(lastSepIndex + 1);
  }

  private static String getParentPath(String path) {
    int lastSepIndex = path.lastIndexOf('/');
    if (lastSepIndex == path.length() - 1) {
      lastSepIndex = path.substring(0, lastSepIndex).lastIndexOf('/');
    }

    return path.substring(0, lastSepIndex);
  }

  public void listDirectory(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String path = args.optString(1);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (path == null || path.isEmpty()) {
                path = "/";
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              FTPFile[] files = listFiles(ftp, path);
              Log.d(
                "FTP",
                "FTPClient (" + ftpId + ") Listing files in " + path
              );
              Log.d(
                "FTP",
                "FTPClient (" + ftpId + ") Found " + files.length + " files."
              );

              JSONArray jsonFiles = new JSONArray();

              for (FTPFile file : files) {
                String filename = file.getName();
                if (filename.equals(".") || filename.equals("..")) {
                  continue;
                }

                JSONObject jsonFile = new JSONObject();
                jsonFile.put("name", filename);
                jsonFile.put("length", file.getSize());
                jsonFile.put("url", joinPath(path, filename));

                if (file.isSymbolicLink()) {
                  jsonFile.put("isLink", true);
                  String linkTarget = file.getLink();
                  jsonFile.put("link", linkTarget);
                  String linkPath = linkTarget.startsWith("/")
                    ? linkTarget
                    : joinPath(path, linkTarget);
                  try {
                    FTPFile[] targetFiles = listFiles(ftp, linkPath);
                    if (targetFiles.length > 0) {
                      FTPFile targetFile = targetFiles[0];
                      jsonFile.put("isFile", targetFile.isFile());
                      jsonFile.put("isDirectory", targetFile.isDirectory());
                      jsonFile.put("url", linkPath);
                    } else {
                      jsonFile.put("isFile", false);
                      jsonFile.put("isDirectory", false);
                    }
                  } catch (Exception e) {
                    // Handle broken symlink
                    jsonFile.put("isFile", false);
                    jsonFile.put("isDirectory", false);
                  }
                } else {
                  jsonFile.put("isLink", false);
                  jsonFile.put("isDirectory", file.isDirectory());
                  jsonFile.put("isFile", file.isFile());
                  jsonFile.put("link", null);
                }

                jsonFile.put(
                  "lastModified",
                  file.getTimestamp().getTimeInMillis()
                );
                jsonFile.put(
                  "canWrite",
                  file.hasPermission(
                    FTPFile.USER_ACCESS,
                    FTPFile.WRITE_PERMISSION
                  )
                );
                jsonFile.put(
                  "canRead",
                  file.hasPermission(
                    FTPFile.USER_ACCESS,
                    FTPFile.READ_PERMISSION
                  )
                );
                jsonFiles.put(jsonFile);
              }
              callback.success(jsonFiles);
            } catch (ParserInitializationException e) {
              callback.error(e.getMessage());
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (IOException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void exists(JSONArray args, Callback callback) {
    
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            String ftpId = args.optString(0);
            String path = args.optString(1);
            try {
              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (path == null || path.isEmpty()) {
                path = "/";
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              // check if file or directory exists
              FTPFile[] ftpFiles = listFiles(ftp, path);
              if (ftpFiles.length > 0) {
                callback.success(1);
              } else {
                callback.success(0);
              }
            } catch (ParserInitializationException e) {
              Log.e("FTP", "FTPClient (" + ftpId + ") path: " + path, e);
              callback.error(e.getMessage());
              Log.e("FTP", "FTPClient (" + ftpId + ") path: " + path, e);
            } catch (FTPConnectionClosedException e) {
              Log.e("FTP", "FTPClient (" + ftpId + ") path: " + path, e);
              callback.error(e.getMessage());
            } catch (IOException e) {
              Log.e("FTP", "FTPClient (" + ftpId + ") path: " + path, e);
              callback.error(e.getMessage());
            } catch (Exception e) {
              Log.e("FTP", "FTPClient (" + ftpId + ") path: " + path, e);
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void sendNoOp(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }
              ftp.sendNoOp();
              callback.success();
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void deleteFile(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String path = args.optString(1);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (path == null || path.isEmpty()) {
                callback.error("Path is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              ftp.deleteFile(path);
              callback.success();
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (IOException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void deleteDirectory(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String path = args.optString(1);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (path == null || path.isEmpty()) {
                callback.error("Path is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              Log.d("FTP", "Deleting directory " + path);
              // delete all files in the directory
              emptyDirectory(path, ftp);

              callback.success();
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (IOException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void rename(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String oldPath = args.optString(1);
              String newPath = args.optString(2);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (oldPath == null || oldPath.isEmpty()) {
                callback.error("Old path is required.");
                return;
              }

              if (newPath == null || newPath.isEmpty()) {
                callback.error("New path is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);

              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              // get list of files in the parent directory
              String parentPath = getParentPath(oldPath);
              FTPFile[] ftpFiles = listFiles(ftp, parentPath);

              Log.d("FTP", "Renaming " + oldPath + " to " + newPath);
              ftp.rename(oldPath, newPath);

              // check if file is renamed successfully
              FTPFile[] newFile = listFiles(ftp, newPath);
              if (newFile.length > 0) {
                callback.success(newPath);
              } else {
                // get latest list of files in the parent directory
                FTPFile[] latestFtpFiles = listFiles(ftp, parentPath);
                // some time src file is renamed and not moved to destination
                // check if for changed file and rename it original name
                FTPFile changedFile = null;
                for (FTPFile file : latestFtpFiles) {
                  boolean found = false;
                  for (FTPFile oldFile : ftpFiles) {
                    if (oldFile.getName().equals(file.getName())) {
                      found = true;
                      break;
                    }
                  }
                  if (!found) {
                    changedFile = file;
                    break;
                  }
                }

                if (changedFile != null) {
                  String changedFilePath = joinPath(
                    parentPath,
                    changedFile.getName()
                  );
                  ftp.rename(changedFilePath, oldPath);
                }
                callback.error("Failed to rename file");
              }

              callback.success();
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (IOException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void downloadFile(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String path = args.optString(1);
              String localFilePath = args.optString(2);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (path == null || path.isEmpty()) {
                callback.error("Path is required.");
                return;
              }

              if (localFilePath == null || localFilePath.isEmpty()) {
                callback.error("Local file is required.");
                return;
              }

              URI uri = new URI(localFilePath);
              File localFile = new File(uri);
              FTPClient ftp = ftpProfiles.get(ftpId);

              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              ftp.setFileType(FTP.BINARY_FILE_TYPE);

              // Delete existing cache file to prevent stale content
              if (localFile.exists()) {
                localFile.delete();
              }

              boolean found = DataConnection.transfer(ftp, () -> {
                try (InputStream inputStream = ftp.retrieveFileStream(path)) {
                  if (inputStream == null) return false;

                  try (
                    FileOutputStream outputStream = new FileOutputStream(localFile)
                  ) {
                    byte[] buffer = new byte[1024];
                    int bytesRead = -1;
                    while ((bytesRead = inputStream.read(buffer)) != -1) {
                      outputStream.write(buffer, 0, bytesRead);
                    }
                  }
                  return true;
                }
              });

              if (!found) {
                Log.d(
                  "FTP",
                  "FTPClient (" + ftpId + ") path: " + path + " - not found"
                );
                callback.error("File not found.");
                return;
              }

              if (!ftp.completePendingCommand()) {
                ftp.logout();
                ftp.disconnect();
                callback.error("File transfer failed.");
                return;
              }

              callback.success();
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (URISyntaxException e) {
              callback.error(e.getMessage());
            } catch (IOException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void uploadFile(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String localFilePath = args.optString(1);
              String remoteFilePath = args.optString(2);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (remoteFilePath == null || remoteFilePath.isEmpty()) {
                callback.error("Path is required.");
                return;
              }

              if (localFilePath == null || localFilePath.isEmpty()) {
                callback.error("Local file is required.");
                return;
              }

              Log.d("FTPUpload", "uploadFile: " + localFilePath);
              URI uri = new URI(localFilePath);
              File localFile = new File(uri);
              FTPClient ftp = ftpProfiles.get(ftpId);

              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              ftp.setFileType(FTP.BINARY_FILE_TYPE);

              Log.d("FTPUpload", "Destination " + remoteFilePath);

              boolean accepted = DataConnection.transfer(ftp, () -> {
                try (
                  InputStream inputStream = new FileInputStream(localFile);
                  OutputStream outputStream = ftp.storeFileStream(remoteFilePath)
                ) {
                  if (outputStream == null) return false;

                  byte[] buffer = new byte[1024];
                  int bytesRead = -1;
                  while ((bytesRead = inputStream.read(buffer)) != -1) {
                    outputStream.write(buffer, 0, bytesRead);
                  }
                  return true;
                }
              });

              if (!accepted) {
                callback.error("File not found.");
                return;
              }

              if (!ftp.completePendingCommand()) {
                ftp.logout();
                ftp.disconnect();
                callback.error("File transfer failed.");
                return;
              }

              callback.success();
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (URISyntaxException e) {
              callback.error(e.getMessage());
            } catch (IOException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void getKeepAlive(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              callback.success((int) ftp.getControlKeepAliveTimeout());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void execCommand(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String command = args.optString(1);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (command == null || command.isEmpty()) {
                callback.error("Command is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              ftp.sendCommand(command);
              String reply = ftp.getReplyString();
              callback.success(reply);
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void isConnected(JSONArray args, Callback callback) {
    RuntimeBaseApplication.getThreadPool()
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              boolean connected = ftp.isConnected();
              callback.success(connected ? 1 : 0);
            } catch (Exception e) {
              Log.e("FTP", "FTPClient", e);
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void disconnect(JSONArray args, Callback callback) {
    RuntimeBaseApplication.getThreadPool()
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp != null) {
                ftp.disconnect();
                ftpProfiles.remove(ftpId);
              }
              callback.success();
            } catch (IOException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void createDirectory(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String path = args.optString(1);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (path == null || path.isEmpty()) {
                callback.error("Path is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              ftp.makeDirectory(path);
              callback.success();
            } catch (IOException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void changeDirectory(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String path = args.optString(1);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (path == null || path.isEmpty()) {
                callback.error("Path is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              ftp.changeWorkingDirectory(path);
              callback.success();
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void changeToParentDirectory(
    JSONArray args,
    Callback callback
  ) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              ftp.changeToParentDirectory();
              callback.success();
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void getWorkingDirectory(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              String workingDirectory = ftp.printWorkingDirectory();
              callback.success(workingDirectory);
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  public void getStat(JSONArray args, Callback callback) {
    connectionQueue(args.optString(0))
      .execute(
        new Runnable() {
          public void run() {
            try {
              String ftpId = args.optString(0);
              String path = args.optString(1);

              if (ftpId == null || ftpId.isEmpty()) {
                callback.error("FTP ID is required.");
                return;
              }

              if (path == null || path.isEmpty()) {
                callback.error("Path is required.");
                return;
              }

              FTPClient ftp = ftpProfiles.get(ftpId);
              if (ftp == null) {
                callback.error("FTP client not found.");
                return;
              }

              FTPFile[] files = listFiles(ftp, path);
              if (files == null || files.length == 0) {
                callback.error("File not found.");
                return;
              }

              FTPFile file = files[0];
              JSONObject stat = new JSONObject();
              stat.put("isFile", file.isFile());
              stat.put("isValid", file.isValid());
              stat.put("isUnknown", file.isUnknown());
              stat.put("isDirectory", file.isDirectory());
              stat.put("isLink", file.isSymbolicLink());
              stat.put("linkCount", file.getHardLinkCount());
              stat.put("length", file.getSize());
              stat.put("name", getBaseName(file.getName()));
              stat.put("lastModified", file.getTimestamp().getTimeInMillis());
              stat.put("link", file.getLink());
              stat.put("group", file.getGroup());
              stat.put("user", file.getUser());
              stat.put(
                "canWrite",
                file.hasPermission(
                  FTPFile.USER_ACCESS,
                  FTPFile.WRITE_PERMISSION
                )
              );
              stat.put(
                "canRead",
                file.hasPermission(FTPFile.USER_ACCESS, FTPFile.READ_PERMISSION)
              );

              callback.success(stat);
            } catch (ParserInitializationException e) {
              callback.error(e.getMessage());
            } catch (FTPConnectionClosedException e) {
              callback.error(e.getMessage());
            } catch (IOException e) {
              callback.error(e.getMessage());
            } catch (Exception e) {
              callback.error(e.getMessage());
            }
          }
        }
      );
  }

  /** Runs one task at a time per connection, as FTPClient is not thread safe. */
  private Executor connectionQueue(String ftpId) {
    Object lock = connectionLocks.computeIfAbsent(ftpId, id -> new Object());
    return task ->
      RuntimeBaseApplication.getThreadPool()
        .execute(() -> {
          synchronized (lock) {
            task.run();
          }
        });
  }

  /** FTPClient.listFiles returns no files, not an error, when a transfer fails. */
  private static FTPFile[] listFiles(FTPClient client, String path)
    throws IOException {
    FTPFile[] files = DataConnection.transfer(
      client,
      () -> client.listFiles(path)
    );
    int reply = client.getReplyCode();
    if (
      !FTPReply.isPositiveCompletion(reply) &&
      reply != FTPReply.FILE_ACTION_NOT_TAKEN &&
      reply != FTPReply.FILE_UNAVAILABLE
    ) {
      throw new IOException(client.getReplyString().trim());
    }
    return files;
  }

  private String getFtpId(
    String host,
    int port,
    String username,
    boolean active,
    boolean secure
  ) {
    return new JSONArray()
      .put(secure ? "ftps" : "ftp")
      .put(username)
      .put(host)
      .put(port)
      .put(active)
      .toString();
  }

  private String errMessage(Exception e) {
    String res = e.getMessage();
    if (res == null || res.equals("")) {
      return e.toString();
    }

    return res;
  }

  private void emptyDirectory(String directory, FTPClient client)
    throws FTPConnectionClosedException, IOException {
    FTPFile[] files = listFiles(client, directory);
    for (FTPFile file : files) {
      String filename = file.getName();
      if (filename.equals(".") || filename.equals("..")) {
        continue;
      }
      if (file.isDirectory()) {
        Log.d("FTP", "Removing directory: " + file.getName());
        emptyDirectory(directory + "/" + file.getName(), client);
      } else {
        Log.d("FTP", "Removing file: " + file.getName());
        client.deleteFile(directory + "/" + file.getName());
      }
    }
    client.removeDirectory(directory);
  }

  private String joinPath(String p1, String p2) {
    if (!p1.endsWith("/")) {
      p1 += "/";
    }
    return p1 + p2;
  }
}
