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

package org.eclipse.edc.extension.mtls;

import okhttp3.OkHttpClient;
import org.eclipse.edc.spi.monitor.Monitor;
import org.eclipse.edc.spi.system.ServiceExtensionContext;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MtlsClientCertExtensionTest {

    @TempDir
    Path tempDir;

    private final ServiceExtensionContext context = mock(ServiceExtensionContext.class);
    private final Monitor monitor = mock(Monitor.class);

    @BeforeEach
    void setUp() {
        when(context.getMonitor()).thenReturn(monitor);
        when(context.getSetting("edc.http.client.timeout.connect", 30)).thenReturn(30);
        when(context.getSetting("edc.http.client.timeout.read", 30)).thenReturn(30);
    }

    @Test
    void name_returnsExpectedValue() {
        assertThat(extensionWithEnv(Map.of()).name()).isEqualTo("mTLS Client Certificate Extension");
    }

    @Test
    void okHttpClient_whenNoKeystorePath_returnsClientAndLogsInfo() {
        var client = extensionWithEnv(Map.of()).okHttpClient(context);

        assertThat(client).isNotNull().isInstanceOf(OkHttpClient.class);
        verify(monitor).info(contains("KEYSTORE_PATH not set"));
    }

    @Test
    void okHttpClient_whenKeystoreFileDoesNotExist_logsWarningAndReturnsClient() {
        var env = Map.of("KEYSTORE_PATH", "/nonexistent/path/client.p12", "KEYSTORE_PASSWORD", "secret");

        var client = extensionWithEnv(env).okHttpClient(context);

        assertThat(client).isNotNull();
        verify(monitor).warning(contains("failed to configure client certificate"));
    }

    @Test
    void okHttpClient_whenValidPkcs12_configuresMtlsAndLogsInfo() throws Exception {
        var keystorePath = generatePkcs12(tempDir.resolve("test.p12"), "changeit");
        var env = Map.of("KEYSTORE_PATH", keystorePath.toString(), "KEYSTORE_PASSWORD", "changeit");

        var client = extensionWithEnv(env).okHttpClient(context);

        assertThat(client).isNotNull();
        verify(monitor).info(contains("client certificate configured from"));
    }

    @Test
    void okHttpClient_whenKeystoreTypeIsJks_usesJksAndConfiguresMtls() throws Exception {
        var keystorePath = generateJks(tempDir.resolve("test.jks"), "changeit");
        var env = Map.of(
                "KEYSTORE_PATH", keystorePath.toString(),
                "KEYSTORE_PASSWORD", "changeit",
                "KEYSTORE_TYPE", "JKS");

        var client = extensionWithEnv(env).okHttpClient(context);

        assertThat(client).isNotNull();
        verify(monitor).info(contains("client certificate configured from"));
    }

    private MtlsClientCertExtension extensionWithEnv(Map<String, String> env) {
        return new MtlsClientCertExtension() {
            @Override
            String getEnv(String name) {
                return env.get(name);
            }
        };
    }

    private Path generatePkcs12(Path target, String password) throws Exception {
        return generateKeystore(target, password, "PKCS12");
    }

    private Path generateJks(Path target, String password) throws Exception {
        return generateKeystore(target, password, "JKS");
    }

    private Path generateKeystore(Path target, String password, String storeType) throws Exception {
        var exitCode = new ProcessBuilder(
                "keytool", "-genkeypair",
                "-keyalg", "RSA", "-keysize", "2048",
                "-validity", "1",
                "-storetype", storeType,
                "-keystore", target.toString(),
                "-storepass", password,
                "-keypass", password,
                "-dname", "CN=test,O=test")
                .redirectErrorStream(true)
                .start()
                .waitFor();
        assertThat(exitCode).as("keytool exit code").isZero();
        return target;
    }
}
