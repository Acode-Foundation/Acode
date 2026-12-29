package com.foxdebug.acode.ftp;

import java.math.BigInteger;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.Date;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.asn1.x509.BasicConstraints;
import org.bouncycastle.asn1.x509.Extension;
import org.bouncycastle.asn1.x509.GeneralName;
import org.bouncycastle.asn1.x509.GeneralNames;
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter;
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder;
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder;

/** Issues server certificates from a CA that only {@link #client} trusts. */
final class TestCertificates {

  private static final X500Name CA_NAME = new X500Name("CN=Acode test CA");
  private static final long DAY_MS = 86400000L;

  private final KeyPair caKeys = keyPair();
  private final X509Certificate ca = issue(CA_NAME, caKeys, null);

  TestCertificates() throws Exception {}

  SSLContext client() throws Exception {
    KeyStore store = emptyStore();
    store.setCertificateEntry("ca", ca);
    TrustManagerFactory trust = TrustManagerFactory.getInstance("PKIX");
    trust.init(store);
    SSLContext context = SSLContext.getInstance("TLS");
    context.init(null, trust.getTrustManagers(), null);
    return context;
  }

  SSLContext server(String hostname) throws Exception {
    KeyPair keys = keyPair();
    X509Certificate certificate = issue(
      new X500Name("CN=" + hostname),
      keys,
      hostname
    );
    KeyStore store = emptyStore();
    store.setKeyEntry(
      "server",
      keys.getPrivate(),
      new char[0],
      new X509Certificate[] { certificate, ca }
    );
    KeyManagerFactory manager = KeyManagerFactory.getInstance("PKIX");
    manager.init(store, new char[0]);
    SSLContext context = SSLContext.getInstance("TLS");
    context.init(manager.getKeyManagers(), null, null);
    return context;
  }

  private X509Certificate issue(X500Name subject, KeyPair keys, String hostname)
    throws Exception {
    long now = System.currentTimeMillis();
    JcaX509v3CertificateBuilder builder = new JcaX509v3CertificateBuilder(
      CA_NAME,
      BigInteger.valueOf(System.nanoTime()),
      new Date(now - DAY_MS),
      new Date(now + DAY_MS),
      subject,
      keys.getPublic()
    );
    builder.addExtension(
      Extension.basicConstraints,
      true,
      new BasicConstraints(hostname == null)
    );
    if (hostname != null) {
      builder.addExtension(
        Extension.subjectAlternativeName,
        false,
        new GeneralNames(new GeneralName(GeneralName.dNSName, hostname))
      );
    }
    return new JcaX509CertificateConverter()
      .getCertificate(
        builder.build(
          new JcaContentSignerBuilder("SHA256withRSA")
            .build(caKeys.getPrivate())
        )
      );
  }

  private static KeyPair keyPair() throws Exception {
    KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
    generator.initialize(2048);
    return generator.generateKeyPair();
  }

  private static KeyStore emptyStore() throws Exception {
    KeyStore store = KeyStore.getInstance("PKCS12");
    store.load(null, null);
    return store;
  }
}
