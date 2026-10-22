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

package de.credativ.edc.extension.requestbody;

import org.eclipse.edc.runtime.metamodel.annotation.Inject;
import org.eclipse.edc.runtime.metamodel.annotation.Setting;
import org.eclipse.edc.spi.system.ServiceExtension;
import org.eclipse.edc.spi.system.ServiceExtensionContext;
import org.eclipse.edc.web.spi.WebService;
import org.eclipse.edc.web.spi.configuration.PortMappingRegistry;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;

public class RequestBodyCaptureExtension implements ServiceExtension {

    @Setting(value = "Enables capturing HTTP request bodies as OTEL span attributes. " +
                     "Disable in production — bodies may contain sensitive data.",
             defaultValue = "false")
    public static final String SETTING_ENABLED = "edc.observability.request.body.enabled";

    @Setting(value = "Maximum number of bytes to capture from the request body per span attribute.",
             defaultValue = "10000")
    public static final String SETTING_MAX_BYTES = "edc.observability.request.body.max.bytes";

    @Setting(value = "Comma-separated list of API context names to register the body capture filter on. " +
                     "Use 'all' to register on every context that is active in the current runtime. " +
                     "EDC Connector contexts: default, management, control, protocol, public. " +
                     "Identity Hub contexts: default, identity, credentials, did, sts.",
             defaultValue = "all")
    public static final String SETTING_CONTEXTS = "edc.observability.request.body.contexts";

    /**
     * Special value for {@link #SETTING_CONTEXTS}: registers the filter on every context
     * that is actually configured in the current runtime (determined via {@link PortMappingRegistry}).
     */
    private static final String ALL_CONTEXTS = "all";

    @Inject
    private WebService webService;

    /**
     * Used to determine which API contexts are active in the current runtime before
     * registering the filter. This avoids the deferred {@link IllegalArgumentException}
     * that {@link WebService#registerResource(String, Object)} would otherwise throw
     * during Jetty startup for unknown context names.
     *
     * <p>API contexts per runtime:
     * <ul>
     *   <li>EDC Connector:   default, management, control, protocol, public</li>
     *   <li>Identity Hub:    default, identity, credentials, did, sts</li>
     *   <li>Issuer Service:  default, identity, did, sts, issuance, issueradmin, statuslist</li>
     * </ul>
     * The only context shared across all runtimes is {@code default}.
     *
     * <p>The registry is queried in {@link #prepare(ServiceExtensionContext)} rather than
     * {@link #initialize(ServiceExtensionContext)} because port mappings are registered by
     * other extensions during their own {@code initialize()} phase. Querying in
     * {@code prepare()} guarantees that all {@code initialize()} calls have completed and
     * the registry reflects the full set of active contexts.
     */
    @Inject
    private PortMappingRegistry portMappingRegistry;

    private ServiceExtensionContext savedContext;

    @Override
    public void initialize(ServiceExtensionContext context) {
        savedContext = context;
    }

    @Override
    public void prepare() {
        var enabled = savedContext.getSetting(SETTING_ENABLED, false);
        if (!enabled) {
            return;
        }

        var maxBytes = savedContext.getSetting(SETTING_MAX_BYTES, 10_000);
        var filter = new RequestBodyCaptureFilter(savedContext.getMonitor(), maxBytes);

        var contextsConfig = savedContext.getSetting(SETTING_CONTEXTS, ALL_CONTEXTS);

        Set<String> activeContexts = portMappingRegistry.getAll().stream()
                .map(pm -> pm.name())
                .collect(Collectors.toSet());

        Set<String> targetContexts;
        if (ALL_CONTEXTS.equalsIgnoreCase(contextsConfig)) {
            targetContexts = activeContexts;
        } else {
            targetContexts = Arrays.stream(contextsConfig.split(","))
                    .map(String::strip)
                    .filter(activeContexts::contains)
                    .collect(Collectors.toSet());
        }

        for (var apiContext : targetContexts) {
            webService.registerResource(apiContext, filter);
        }

        savedContext.getMonitor().info("RequestBodyCaptureExtension: body capture enabled on contexts %s (max %d bytes)"
                .formatted(targetContexts, maxBytes));
    }
}
