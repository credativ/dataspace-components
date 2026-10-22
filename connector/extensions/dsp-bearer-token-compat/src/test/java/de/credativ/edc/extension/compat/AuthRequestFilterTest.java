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

import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.core.MultivaluedHashMap;
import jakarta.ws.rs.core.UriInfo;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AuthRequestFilterTest {

    private static final String DSP_URL = "http://example.com/api/dsp/catalog/request";
    private static final String DSP_2025_URL = "http://example.com/api/dsp/2025-1/catalog/request";
    private static final String TOKEN = "eyJraWQiOiJ0ZXN0In0.payload.sig";

    private final AuthRequestFilter filter = new AuthRequestFilter();

    @Test
    void addsBearerPrefix_whenMissing() {
        var headers = new MultivaluedHashMap<String, String>();
        var ctx = mockContext(DSP_URL, TOKEN);
        when(ctx.getHeaders()).thenReturn(headers);

        filter.filter(ctx);

        assertThat(headers.get("Authorization")).isEqualTo(List.of("Bearer " + TOKEN));
    }

    @Test
    void doesNotModify_whenBearerPrefixAlreadyPresent() {
        var ctx = mockContext(DSP_URL, "Bearer " + TOKEN);

        filter.filter(ctx);

        verify(ctx, never()).getHeaders();
    }

    @Test
    void doesNotModify_whenAuthHeaderAbsent() {
        var ctx = mockContext(DSP_URL, null);

        filter.filter(ctx);

        verify(ctx, never()).getHeaders();
    }

    @Test
    void doesNotModify_forDsp2025Path() {
        var ctx = mockContext(DSP_2025_URL, TOKEN);

        filter.filter(ctx);

        verify(ctx, never()).getHeaders();
    }

    private ContainerRequestContext mockContext(String uri, String authHeader) {
        var uriInfo = mock(UriInfo.class);
        when(uriInfo.getRequestUri()).thenReturn(URI.create(uri));

        var ctx = mock(ContainerRequestContext.class);
        when(ctx.getUriInfo()).thenReturn(uriInfo);
        when(ctx.getHeaderString("Authorization")).thenReturn(authHeader);

        return ctx;
    }
}
