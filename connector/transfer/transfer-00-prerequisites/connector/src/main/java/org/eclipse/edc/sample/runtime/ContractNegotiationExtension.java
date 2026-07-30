/*
 *  Copyright (c) 2024 Masud
 *
 *  This program and the accompanying materials are made available under the
 *  terms of the Apache License, Version 2.0 which is available at
 *  https://www.apache.org/licenses/LICENSE-2.0
 *
 *  SPDX-License-Identifier: Apache-2.0
 *
 *  Contributors:
 *       Masud - initial API and implementation
 *       credativ GmbH - modifications
 *
 */

package org.eclipse.edc.sample.runtime;

import org.eclipse.edc.spi.system.ServiceExtension;
import org.eclipse.edc.spi.system.ServiceExtensionContext;

public class ContractNegotiationExtension implements ServiceExtension {

    @Override
    public String name() {
        return "Policy trace function";
    }

    @Override
    public void initialize(ServiceExtensionContext context) {
        var monitor = context.getMonitor();

    }
}
