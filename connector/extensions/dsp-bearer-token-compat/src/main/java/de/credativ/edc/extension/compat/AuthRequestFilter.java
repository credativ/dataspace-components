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
import jakarta.ws.rs.container.ContainerRequestFilter;
import jakarta.ws.rs.core.HttpHeaders;

import java.util.List;

import static org.eclipse.edc.protocol.dsp.spi.type.Dsp2025Constants.V_2025_1_PATH;

/**
 * JAX-RS request filter that adds a {@code Bearer } prefix to inbound DSP Authorization headers
 * that lack it. This provides backward compatibility with tractus-x EDC connectors based on
 * eclipse-edc &lt; 0.14.0, which send the JWT directly without the Bearer prefix.
 *
 * <p>Requests targeting the DSP 2025/1 path ({@code /2025-1}) are left unchanged because
 * connectors implementing that version already include the prefix.
 */
public class AuthRequestFilter implements ContainerRequestFilter {

    private static final String BEARER_PREFIX = "Bearer ";

    @Override
    public void filter(ContainerRequestContext requestContext) {
        var requestUri = requestContext.getUriInfo().getRequestUri().toString();

        if (!requestUri.contains(V_2025_1_PATH)) {
            var authHeader = requestContext.getHeaderString(HttpHeaders.AUTHORIZATION);
            if (authHeader != null && !authHeader.startsWith(BEARER_PREFIX)) {
                requestContext.getHeaders().put(HttpHeaders.AUTHORIZATION, List.of(BEARER_PREFIX + authHeader));
            }
        }
    }
}
