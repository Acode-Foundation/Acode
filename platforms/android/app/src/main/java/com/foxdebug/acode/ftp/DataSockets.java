package com.foxdebug.acode.ftp;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import javax.net.ServerSocketFactory;
import org.apache.commons.net.DefaultSocketFactory;

/**
 * Opens data sockets that report the control connection's port. Android looks up
 * TLS sessions by host and the socket's port, so this lets data connections
 * resume the control session, which many FTPS servers require.
 */
final class DataSockets extends DefaultSocketFactory {

  private final int controlPort;

  DataSockets(int controlPort) {
    this.controlPort = controlPort;
  }

  @Override
  public Socket createSocket() {
    return new Socket() {
      @Override
      public int getPort() {
        return controlPort;
      }
    };
  }

  ServerSocketFactory serverFactory() {
    return new ServerSocketFactory() {
      @Override
      public ServerSocket createServerSocket(int port) throws IOException {
        return createServerSocket(port, 0, null);
      }

      @Override
      public ServerSocket createServerSocket(int port, int backlog)
        throws IOException {
        return createServerSocket(port, backlog, null);
      }

      @Override
      public ServerSocket createServerSocket(
        int port,
        int backlog,
        InetAddress address
      ) throws IOException {
        return new ServerSocket(port, backlog, address) {
          @Override
          public Socket accept() throws IOException {
            Socket socket = createSocket();
            implAccept(socket);
            return socket;
          }
        };
      }
    };
  }
}
