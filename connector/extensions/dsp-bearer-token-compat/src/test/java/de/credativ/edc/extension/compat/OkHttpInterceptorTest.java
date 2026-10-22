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

package de.credativ.edc.extension.compat;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import org.eclipse.edc.protocol.dsp.catalog.http.api.CatalogApiPaths;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;

import static org.assertj.core.api.Assertions.assertThat;

class OkHttpInterceptorTest {

    private static final String BEARER_TOKEN = "Bearer eyJraWQiOiJ0ZXN0In0.payload.sig";
    private static final String RAW_TOKEN = "eyJraWQiOiJ0ZXN0In0.payload.sig";
    // DSP v0.8 JSON-LD namespace used to detect legacy DSP requests
    private static final String DSPACE_SCHEMA = "https://w3id.org/dspace/v0.8/";
    private static final MediaType JSON = MediaType.parse("application/json");

    private MockWebServer server;
    private OkHttpClient client;

    @BeforeEach
    void setUp() throws IOException {
        server = new MockWebServer();
        server.start();
        client = new OkHttpClient.Builder()
                .addInterceptor(new OkHttpInterceptor())
                .build();
    }

    @AfterEach
    void tearDown() throws IOException {
        server.shutdown();
    }

    @Test
    void stripsBearer_forDspCatalogRequestWithDspBody() throws Exception {
        server.enqueue(new MockResponse().setResponseCode(200));

        var body = "{\"@context\":[\"" + DSPACE_SCHEMA + "\"]}";
        var url = server.url(CatalogApiPaths.BASE_PATH + CatalogApiPaths.CATALOG_REQUEST).toString();
        execute(url, BEARER_TOKEN, body);

        assertThat(server.takeRequest().getHeader("Authorization")).isEqualTo(RAW_TOKEN);
    }

    @Test
    void doesNotStripBearer_forDspPathWithNonDspBody() throws Exception {
        server.enqueue(new MockResponse().setResponseCode(200));

        var body = "{\"@context\":[\"https://some-other-schema.org/\"]}";
        var url = server.url(CatalogApiPaths.BASE_PATH + CatalogApiPaths.CATALOG_REQUEST).toString();
        execute(url, BEARER_TOKEN, body);

        assertThat(server.takeRequest().getHeader("Authorization")).isEqualTo(BEARER_TOKEN);
    }

    @Test
    void stripsBearer_forDspPathWithoutBody() throws Exception {
        server.enqueue(new MockResponse().setResponseCode(200));

        var url = server.url("/.well-known/dspace-version").toString();
        new Request.Builder().url(url).header("Authorization", BEARER_TOKEN).get().build();
        client.newCall(new Request.Builder()
                .url(url)
                .header("Authorization", BEARER_TOKEN)
                .get()
                .build()).execute();

        assertThat(server.takeRequest().getHeader("Authorization")).isEqualTo(RAW_TOKEN);
    }

    @Test
    void doesNotModify_forNonDspPath() throws Exception {
        server.enqueue(new MockResponse().setResponseCode(200));

        var url = server.url("/api/management/assets").toString();
        execute(url, BEARER_TOKEN, "{}");

        assertThat(server.takeRequest().getHeader("Authorization")).isEqualTo(BEARER_TOKEN);
    }

    @Test
    void doesNotModify_forDsp2025Path() throws Exception {
        server.enqueue(new MockResponse().setResponseCode(200));

        var body = "{\"@context\":[\"" + DSPACE_SCHEMA + "\"]}";
        var url = server.url("/2025-1" + CatalogApiPaths.BASE_PATH + CatalogApiPaths.CATALOG_REQUEST).toString();
        execute(url, BEARER_TOKEN, body);

        assertThat(server.takeRequest().getHeader("Authorization")).isEqualTo(BEARER_TOKEN);
    }

    private void execute(String url, String authHeader, String body) throws IOException {
        client.newCall(new Request.Builder()
                .url(url)
                .header("Authorization", authHeader)
                .post(RequestBody.create(body, JSON))
                .build()).execute();
    }
}
