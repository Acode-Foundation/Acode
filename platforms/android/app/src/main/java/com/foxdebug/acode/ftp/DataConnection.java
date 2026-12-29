package com.foxdebug.acode.ftp;

import java.io.IOException;
import java.net.Socket;
import org.apache.commons.net.ftp.FTPClient;
import org.apache.commons.net.ftp.FTPReply;

final class DataConnection {

  interface Opener {
    Socket open() throws IOException;
  }

  private DataConnection() {}

  static Socket open(FTPClient client, Opener opener) throws IOException {
    try {
      Socket socket = opener.open();
      if (socket != null || !isActiveModeRefused(client)) return socket;

      client.enterLocalPassiveMode();
      return opener.open();
    } catch (IOException error) {
      // The server's reply to this transfer is still pending and would be read
      // as the answer to the next command, so the connection can't be reused.
      try {
        client.disconnect();
      } catch (IOException disconnectError) {
        error.addSuppressed(disconnectError);
      }
      throw error;
    }
  }

  private static boolean isActiveModeRefused(FTPClient client) {
    if (
      client.getDataConnectionMode() != FTPClient.ACTIVE_LOCAL_DATA_CONNECTION_MODE
    ) return false;

    int reply = client.getReplyCode();
    return (
      reply == FTPReply.CANNOT_OPEN_DATA_CONNECTION ||
      (reply >= FTPReply.UNRECOGNIZED_COMMAND &&
        reply <= FTPReply.COMMAND_NOT_IMPLEMENTED_FOR_PARAMETER)
    );
  }
}
