/*
 *  Copyright (c) 2025 credativ GmbH
 *
 *  This program and the accompanying materials are made available under the
 *  terms of the Apache License, Version 2.0 which is available at
 *  https://www.apache.org/licenses/LICENSE-2.0
 *
 *  SPDX-License-Identifier: Apache-2.0
 *
 *  Contributors:
 *       credativ GmbH - initial API and implementation
 *
 */

package de.credativ.edc.extension.mtls;

import okhttp3.OkHttpClient;
import org.eclipse.edc.runtime.metamodel.annotation.Provider;
import org.eclipse.edc.spi.system.ServiceExtension;
import org.eclipse.edc.spi.system.ServiceExtensionContext;

import java.io.FileInputStream;
import java.security.KeyStore;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

/**
 * Provides a custom {@link OkHttpClient} configured for mutual TLS (mTLS).
 *
 * <p>When the environment variables {@code KEYSTORE_PATH} and {@code KEYSTORE_PASSWORD}
 * are set (populated by {@code keytool-generator.sh}), the OkHttp client is initialized
 * with the corresponding PKCS12 keystore so that it presents a client certificate on
 * outbound TLS connections that require it.
 *
 * <p>The existing JVM truststore ({@code javax.net.ssl.trustStore}) is preserved so
 * that server-certificate validation continues to work as before.
 *
 * <p>When {@code KEYSTORE_PATH} is not set the extension is a no-op and returns a
 * plain {@link OkHttpClient} without client certificate configuration.
 */
public class MtlsClientCertExtension implements ServiceExtension {

    @Override
    public String name() {
        return "mTLS Client Certificate Extension";
    }

    @Provider
    public OkHttpClient okHttpClient(ServiceExtensionContext context) {
        var connectTimeout = context.getSetting("edc.http.client.timeout.connect", 30);
        var readTimeout = context.getSetting("edc.http.client.timeout.read", 30);

        var builder = new OkHttpClient.Builder()
                .connectTimeout(connectTimeout, TimeUnit.SECONDS)
                .readTimeout(readTimeout, TimeUnit.SECONDS);

        var keystorePath = getEnv("KEYSTORE_PATH");
        var keystorePassword = getEnv("KEYSTORE_PASSWORD");
        var keystoreType = getEnv("KEYSTORE_TYPE");
        if (keystoreType == null || keystoreType.isBlank()) {
            keystoreType = "PKCS12";
        }

        if (keystorePath == null || keystorePath.isBlank()) {
            context.getMonitor().info("MtlsClientCertExtension: KEYSTORE_PATH not set, skipping client certificate configuration");
            return builder.build();
        }

        try {
            // --- Client keystore (private key + certificate chain) ---
            var keyStore = KeyStore.getInstance(keystoreType);
            try (var fis = new FileInputStream(keystorePath)) {
                keyStore.load(fis, keystorePassword != null ? keystorePassword.toCharArray() : new char[0]);
            }
            var kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            kmf.init(keyStore, keystorePassword != null ? keystorePassword.toCharArray() : new char[0]);

            // --- Truststore (CA certificates, populated by keytool-generator.sh) ---
            var truststorePath = System.getProperty("javax.net.ssl.trustStore");
            var truststorePassword = System.getProperty("javax.net.ssl.trustStorePassword", "changeit");
            var tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            if (truststorePath != null && !truststorePath.isBlank()) {
                var trustStore = KeyStore.getInstance("JKS");
                try (var fis = new FileInputStream(truststorePath)) {
                    trustStore.load(fis, truststorePassword.toCharArray());
                }
                tmf.init(trustStore);
            } else {
                tmf.init((KeyStore) null); // fall back to JVM default trust anchors
            }

            var trustManagers = tmf.getTrustManagers();
            var trustManager = (X509TrustManager) trustManagers[0];

            var sslContext = SSLContext.getInstance("TLS");
            sslContext.init(kmf.getKeyManagers(), trustManagers, null);

            builder.sslSocketFactory(sslContext.getSocketFactory(), trustManager);
            context.getMonitor().info("MtlsClientCertExtension: client certificate configured from " + keystorePath);

        } catch (Exception e) {
            context.getMonitor().warning("MtlsClientCertExtension: failed to configure client certificate – " + e.getMessage());
        }

        return builder.build();
    }

    // Overridable in tests to inject controlled environment variables without reflection.
    String getEnv(String name) {
        return System.getenv(name);
    }
}
