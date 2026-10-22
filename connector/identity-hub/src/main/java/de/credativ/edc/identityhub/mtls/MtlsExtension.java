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

package de.credativ.edc.identityhub.mtls;

import dev.failsafe.RetryPolicy;
import okhttp3.OkHttpClient;
import okhttp3.Response;
import org.eclipse.edc.http.client.EdcHttpClientImpl;
import org.eclipse.edc.http.spi.EdcHttpClient;
import org.eclipse.edc.iam.did.spi.resolution.DidResolverRegistry;
import org.eclipse.edc.iam.did.web.resolution.WebDidResolver;
import org.eclipse.edc.identityhub.spi.verifiablecredentials.CredentialRequestManager;
import org.eclipse.edc.runtime.metamodel.annotation.Inject;
import org.eclipse.edc.spi.monitor.Monitor;
import org.eclipse.edc.spi.system.ServiceExtension;
import org.eclipse.edc.spi.system.ServiceExtensionContext;
import org.eclipse.edc.spi.types.TypeManager;

import java.io.FileInputStream;
import java.security.KeyStore;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

/**
 * Configures mutual TLS (mTLS) for outbound DID-Web resolution and credential requests
 * in the Identity Hub.
 *
 * <h2>Root cause</h2>
 * <p>OkHttp 5.x {@code Platform.newSslSocketFactory(trustManager)} creates a fresh
 * {@code SSLContext} with {@code init(null, arrayOf(trustManager), null)} — <em>null key
 * managers</em> — so every default-constructed {@code OkHttpClient} ends up with
 * {@code DummyX509KeyManager}, which never presents a client certificate.
 *
 * <p>{@link SSLContext#setDefault} does NOT help because OkHttp 5.x calls
 * {@code SSLContext.getInstance("TLS")} directly and ignores the JVM default.
 *
 * <h2>Fix</h2>
 * <p>Two HTTP clients need mTLS on outbound connections to {@code example-provider.dataspace.example}:
 * <ol>
 *   <li><b>DID resolution</b> via {@code WebDidResolver} — replaced in {@link #start()} by
 *       registering a new {@code WebDidResolver} built with an OkHttpClient that has
 *       {@code sslSocketFactory(ourContext, trustManager)} set explicitly.
 *       {@link DidResolverRegistry#register} uses map {@code put()}, so the replacement
 *       silently overwrites the plain resolver that {@code WebDidExtension} registered during
 *       {@code initialize()}.
 *   <li><b>Credential request</b> via {@code CredentialRequestManagerImpl.httpClient} —
 *       patched in {@link #start()} via reflection before the state machine starts.
 *       {@code MtlsExtension} has fewer DI dependencies than {@code CoreServicesExtension},
 *       so its {@code start()} runs first (state machine not yet running), making the patch
 *       race-condition-free.
 * </ol>
 *
 * <p>{@link SSLContext#setDefault} is still called as belt-and-suspenders for non-OkHttp
 * HTTPS consumers in the same JVM (e.g. {@code HttpsURLConnection}).
 *
 * <p>When the environment variable {@code KEYSTORE_PATH} is not set the extension is a no-op.
 */
public class MtlsExtension implements ServiceExtension {

    @Inject
    private DidResolverRegistry resolverRegistry;

    @Inject
    private TypeManager typeManager;

    private SSLContext mtlsSslContext;
    private X509TrustManager mtlsTrustManager;
    private Monitor monitor;
    private boolean useHttpsScheme;
    private int connectTimeout;
    private int readTimeout;
    private ServiceExtensionContext savedContext;

    @Override
    public String name() {
        return "mTLS Client Certificate Extension";
    }

    @Override
    public void initialize(ServiceExtensionContext context) {
        this.savedContext = context;
        this.monitor = context.getMonitor();
        this.useHttpsScheme = context.getSetting("edc.iam.did.web.use.https", true);
        this.connectTimeout = context.getSetting("edc.http.client.timeout.connect", 30);
        this.readTimeout = context.getSetting("edc.http.client.timeout.read", 30);

        var keystorePath = System.getenv("KEYSTORE_PATH");
        if (keystorePath == null || keystorePath.isBlank()) {
            monitor.info("MtlsExtension: KEYSTORE_PATH not set, mTLS will not be configured");
            return;
        }

        try {
            buildMtlsSslContext(keystorePath);
            // Belt-and-suspenders: affects non-OkHttp HTTPS clients in the same JVM.
            // OkHttp 5.x ignores this (it creates its own SSLContext internally).
            SSLContext.setDefault(mtlsSslContext);
            monitor.info("MtlsExtension: mTLS SSLContext built and registered as JVM default (keystore: " + keystorePath + ")");
        } catch (Exception e) {
            monitor.warning("MtlsExtension: failed to configure mTLS – " + e.getMessage());
        }
    }

    /**
     * Replaces mTLS-needing HTTP clients after all extensions have been initialised.
     *
     * <p>Two replacements happen here:
     * <ol>
     *   <li>Register a new {@link WebDidResolver} backed by our mTLS {@link OkHttpClient}.
     *       This overwrites the plain resolver registered by {@code WebDidExtension.initialize()}.
     *   <li>Reflectively patch {@code CredentialRequestManager.httpClient} with a fresh mTLS
     *       {@link EdcHttpClient}. This runs before {@code CoreServicesExtension.start()} starts
     *       the state machine, so there is no race condition.
     * </ol>
     */
    @Override
    public void start() {
        if (mtlsSslContext == null || mtlsTrustManager == null) {
            return; // mTLS not configured – leave all defaults untouched
        }

        // 1. Replace WebDidResolver (DID resolution)
        var mtlsEdcHttpClient = buildMtlsEdcHttpClient("WebDidResolver");
        var resolver = new WebDidResolver(mtlsEdcHttpClient, useHttpsScheme, typeManager.getMapper(), monitor);
        resolverRegistry.register(resolver); // put() overwrites the existing "web" entry
        monitor.info("MtlsExtension: mTLS WebDidResolver registered, replacing plain resolver");

        // 2. Patch CredentialRequestManager (credential issuance HTTP call)
        patchCredentialRequestManagerHttpClient();
    }

    /**
     * Uses reflection to replace the {@code httpClient} field in the
     * {@code CredentialRequestManager} implementation with an mTLS-capable client.
     *
     * <p>This is safe because {@code MtlsExtension.start()} runs before
     * {@code CoreServicesExtension.start()} (fewer DI dependencies), so the state machine
     * has not yet started when this method executes.
     */
    private void patchCredentialRequestManagerHttpClient() {
        var credentialRequestManager = savedContext.getService(CredentialRequestManager.class);
        if (credentialRequestManager == null) {
            monitor.info("MtlsExtension: CredentialRequestManager not found in service registry, skipping httpClient patch");
            return;
        }

        try {
            var field = credentialRequestManager.getClass().getDeclaredField("httpClient");
            field.setAccessible(true);
            field.set(credentialRequestManager, buildMtlsEdcHttpClient("CredentialRequestManager"));
            monitor.info("MtlsExtension: patched " +
                    credentialRequestManager.getClass().getSimpleName() + ".httpClient with mTLS EdcHttpClient");
        } catch (NoSuchFieldException e) {
            monitor.warning("MtlsExtension: " +
                    credentialRequestManager.getClass().getSimpleName() +
                    " has no 'httpClient' field – EDC class structure may have changed: " + e.getMessage());
        } catch (Exception e) {
            monitor.warning("MtlsExtension: failed to patch CredentialRequestManager.httpClient – " + e.getMessage());
        }
    }

    private void buildMtlsSslContext(String keystorePath) throws Exception {
        var keystorePassword = System.getenv("KEYSTORE_PASSWORD");
        var keystoreType = System.getenv("KEYSTORE_TYPE");
        if (keystoreType == null || keystoreType.isBlank()) {
            keystoreType = "PKCS12";
        }
        var passwordChars = keystorePassword != null ? keystorePassword.toCharArray() : new char[0];

        // --- Client keystore (private key + certificate chain) ---
        var keyStore = KeyStore.getInstance(keystoreType);
        try (var fis = new FileInputStream(keystorePath)) {
            keyStore.load(fis, passwordChars);
        }
        var kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        kmf.init(keyStore, passwordChars);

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
        mtlsTrustManager = (X509TrustManager) trustManagers[0];
        mtlsSslContext = SSLContext.getInstance("TLS");
        mtlsSslContext.init(kmf.getKeyManagers(), trustManagers, null);
    }

    /**
     * Builds an {@link EdcHttpClient} whose underlying {@link OkHttpClient} has
     * {@code sslSocketFactory} set explicitly — bypassing OkHttp 5.x's
     * {@code Platform.newSslSocketFactory()} which would produce a {@code DummyX509KeyManager}.
     *
     * @param label used only for log output
     */
    private EdcHttpClient buildMtlsEdcHttpClient(String label) {
        var okHttpClient = new OkHttpClient.Builder()
                .connectTimeout(connectTimeout, TimeUnit.SECONDS)
                .readTimeout(readTimeout, TimeUnit.SECONDS)
                // Explicit factory prevents OkHttp from creating its own SSLContext with null key managers
                .sslSocketFactory(mtlsSslContext.getSocketFactory(), mtlsTrustManager)
                .build();
        monitor.info("MtlsExtension: building mTLS EdcHttpClient for " + label);
        var retryPolicy = RetryPolicy.<Response>builder().withMaxRetries(0).build();
        return new EdcHttpClientImpl(okHttpClient, retryPolicy, monitor);
    }
}
