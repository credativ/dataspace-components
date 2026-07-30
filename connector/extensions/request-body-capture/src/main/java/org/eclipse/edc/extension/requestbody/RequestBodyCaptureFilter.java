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

package org.eclipse.edc.extension.requestbody;

import io.opentelemetry.api.trace.Span;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerRequestFilter;
import jakarta.ws.rs.ext.Provider;
import org.eclipse.edc.spi.monitor.Monitor;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

@Provider
public class RequestBodyCaptureFilter implements ContainerRequestFilter {

    private final int maxBytes;
    private final Monitor monitor;

    public RequestBodyCaptureFilter(Monitor monitor, int maxBytes) {
        this.monitor = monitor;
        this.maxBytes = maxBytes;
    }

    @Override
    public void filter(ContainerRequestContext ctx) throws IOException {
        if (!ctx.hasEntity()) {
            return;
        }

        var bytes = ctx.getEntityStream().readNBytes(maxBytes);
        // Reset the stream so the actual request handler can still read the body
        ctx.setEntityStream(new ByteArrayInputStream(bytes));

        var span = Span.current();
        if (span == null || !span.isRecording()) {
            return;
        }

        var body = new String(bytes, StandardCharsets.UTF_8);
        span.setAttribute("http.request.body", body);

        if (bytes.length == maxBytes) {
            span.setAttribute("http.request.body.truncated", true);
        }
    }
}
