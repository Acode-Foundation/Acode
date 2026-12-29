package com.foxdebug.acode.ftp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import org.apache.commons.net.ftp.FTPClient;
import org.junit.Test;

public class DataConnectionTest {

  @Test
  public void resumesTheControlSessionForEveryTransfer() throws Exception {
    TestCertificates certificates = new TestCertificates();
    SSLContext tls = certificates.server("localhost");
    try (FtpTestServer server = new FtpTestServer(tls, tls)) {
      ProtectedFtpClient client = connect(certificates, server);

      for (int transfer = 0; transfer < 3; transfer++) {
        assertEquals(1, client.listFiles("/").length);
        assertEquals(226, client.getReplyCode());
      }
      assertTrue(server.commands.contains("PROT P"));
      client.disconnect();
    }
  }

  @Test
  public void rejectsADataCertificateForAnotherHost() throws Exception {
    TestCertificates certificates = new TestCertificates();
    try (
      FtpTestServer server = new FtpTestServer(
        certificates.server("localhost"),
        certificates.server("other.test")
      )
    ) {
      ProtectedFtpClient client = connect(certificates, server);

      assertThrows(SSLException.class, () -> client.listFiles("/"));
      assertFalse(client.isConnected());
    }
  }

  @Test
  public void usesPassiveModeWhenTheServerRefusesActive() throws Exception {
    try (FtpTestServer server = new FtpTestServer(null, null)) {
      PlainFtpClient client = new PlainFtpClient();
      client.connect("localhost", server.port());
      client.login("user", "password");
      client.enterLocalActiveMode();

      assertEquals(1, client.listFiles("/").length);
      assertEquals(
        FTPClient.PASSIVE_LOCAL_DATA_CONNECTION_MODE,
        client.getDataConnectionMode()
      );
      client.disconnect();
    }
  }

  private static ProtectedFtpClient connect(
    TestCertificates certificates,
    FtpTestServer server
  ) throws Exception {
    ProtectedFtpClient client = new ProtectedFtpClient(certificates.client());
    client.connect("localhost", server.port());
    client.enterLocalPassiveMode();
    assertTrue(client.login("user", "password"));
    client.protectDataConnections();
    return client;
  }
}
