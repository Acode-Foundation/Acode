package com.foxdebug.acode.ftp

import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.asn1.x509.BasicConstraints
import org.bouncycastle.asn1.x509.Extension
import org.bouncycastle.asn1.x509.GeneralName
import org.bouncycastle.asn1.x509.GeneralNames
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.math.BigInteger
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.cert.X509Certificate
import java.util.Date
import java.util.concurrent.TimeUnit
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory

/** Issues server certificates from a CA that only [client] trusts. */
internal class TestCertificates {
    private val caName = X500Name("CN=Acode test CA")
    private val caKeys = keyPair()
    private val ca = issue(caName, caKeys, null)

    fun client(): SSLContext {
        val store = emptyStore().apply { setCertificateEntry("ca", ca) }
        val trust = TrustManagerFactory.getInstance("PKIX").apply { init(store) }
        return SSLContext.getInstance("TLS").apply { init(null, trust.trustManagers, null) }
    }

    fun server(hostname: String): SSLContext {
        val keys = keyPair()
        val certificate = issue(X500Name("CN=$hostname"), keys, hostname)
        val password = CharArray(0)
        val store = emptyStore().apply {
            setKeyEntry("server", keys.private, password, arrayOf(certificate, ca))
        }
        val manager = KeyManagerFactory.getInstance("PKIX").apply { init(store, password) }
        return SSLContext.getInstance("TLS").apply { init(manager.keyManagers, null, null) }
    }

    private fun issue(subject: X500Name, keys: KeyPair, hostname: String?): X509Certificate {
        val now = System.currentTimeMillis()
        val day = TimeUnit.DAYS.toMillis(1)
        val builder = JcaX509v3CertificateBuilder(
            caName,
            BigInteger.valueOf(System.nanoTime()),
            Date(now - day),
            Date(now + day),
            subject,
            keys.public
        )
        builder.addExtension(Extension.basicConstraints, true, BasicConstraints(hostname == null))
        hostname?.let {
            val names = GeneralNames(GeneralName(GeneralName.dNSName, it))
            builder.addExtension(Extension.subjectAlternativeName, false, names)
        }
        val signer = JcaContentSignerBuilder("SHA256withRSA").build(caKeys.private)
        return JcaX509CertificateConverter().getCertificate(builder.build(signer))
    }

    private fun keyPair(): KeyPair =
        KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()

    private fun emptyStore(): KeyStore =
        KeyStore.getInstance("PKCS12").apply { load(null, null) }
}
