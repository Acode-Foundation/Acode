package com.foxdebug.acode.ftp;

import java.io.IOException;
import java.net.Socket;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import org.apache.commons.net.ftp.FTPSClient;
import org.apache.commons.net.util.SSLSocketUtils;

/** Explicit FTPS client that protects data connections like the control one. */
final class ProtectedFtpClient extends FTPSClient {

  // TLS 1.3 session tickets work once, and closing an upload with an unread one
  // makes servers report a failed transfer. A TLS 1.2 session can be reused.
  private static final String[] PROTOCOLS = { "TLSv1.2" };

  private final SSLContext sslContext;

  ProtectedFtpClient(SSLContext sslContext) {
    super(false, sslContext);
    this.sslContext = sslContext;
    setEnabledProtocols(PROTOCOLS);
    setEndpointCheckingEnabled(true);
  }

  void protectDataConnections() throws IOException {
    execPBSZ(0);
    execPROT("P");
    // execPROT installs TLS factories that neither check the host name nor
    // resume the control session, so open plain sockets and secure them here.
    DataSockets dataSockets = new DataSockets(getRemotePort());
    setSocketFactory(dataSockets);
    setServerSocketFactory(dataSockets.serverFactory());
  }

  @Override
  protected Socket _openDataConnection_(String command, String arg)
    throws IOException {
    return DataConnection.open(
      this,
      () -> secure(super._openDataConnection_(command, arg))
    );
  }

  private Socket secure(Socket socket) throws IOException {
    if (socket == null) return null;
    try {
      SSLSocket secured = (SSLSocket) sslContext
        .getSocketFactory()
        .createSocket(socket, _hostname_, socket.getPort(), true);
      secured.setEnabledProtocols(PROTOCOLS);
      secured.setSoTimeout(socket.getSoTimeout());
      SSLSocketUtils.enableEndpointNameVerification(secured);
      secured.startHandshake();
      return secured;
    } catch (IOException error) {
      socket.close();
      throw error;
    }
  }
}
