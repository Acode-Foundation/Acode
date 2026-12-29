package com.foxdebug.acode.ftp;

import java.io.IOException;
import java.net.Socket;
import org.apache.commons.net.ftp.FTPClient;

final class PlainFtpClient extends FTPClient {

  @Override
  protected Socket _openDataConnection_(String command, String arg)
    throws IOException {
    return DataConnection.open(
      this,
      () -> super._openDataConnection_(command, arg)
    );
  }
}
