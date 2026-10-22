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

import okhttp3.OkHttpClient;
import org.eclipse.edc.runtime.metamodel.annotation.Extension;
import org.eclipse.edc.runtime.metamodel.annotation.Inject;
import org.eclipse.edc.runtime.metamodel.annotation.Provider;
import org.eclipse.edc.spi.system.ServiceExtension;

/**
 * Wraps the shared {@link OkHttpClient} with {@link OkHttpInterceptor} so that outbound DSP
 * requests to older tractus-x EDC connectors have the {@code Bearer } prefix stripped.
 */
@Extension("OkHttp Bearer-token compat interceptor")
public class OkHttpInterceptorExtension implements ServiceExtension {

    @Inject
    private OkHttpClient okHttpClient;

    @Provider
    public OkHttpClient okHttpClient() {
        return okHttpClient.newBuilder()
                .addInterceptor(new OkHttpInterceptor())
                .build();
    }
}
