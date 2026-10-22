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

import org.eclipse.edc.identityhub.spi.transformation.ScopeToCriterionTransformer;
import org.eclipse.edc.runtime.metamodel.annotation.Extension;
import org.eclipse.edc.runtime.metamodel.annotation.Provider;
import org.eclipse.edc.spi.system.ServiceExtension;

import static de.credativ.edc.extension.compat.ScopeCompatExtension.NAME;

/**
 * Replaces the default {@code EdcScopeToCriterionTransformer} with a backward-compatible
 * implementation that also accepts the legacy Tractus-X scope namespace
 * {@code org.eclipse.tractusx.vc.type}.
 *
 * <p>This allows older Tractus-X EDC connectors (using eclipse-edc &lt; 0.9.0 namespacing)
 * to query our Identity Hub for Verifiable Presentations during contract negotiation.
 */
@Extension(NAME)
public class ScopeCompatExtension implements ServiceExtension {

    public static final String NAME = "Contract negotiation scope namespace compatibility";

    @Provider
    public ScopeToCriterionTransformer scopeToCriterionTransformer() {
        return new TractusxCompatScopeToCriterionTransformer();
    }
}
