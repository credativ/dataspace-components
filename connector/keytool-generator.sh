#!/bin/bash
# SPDX-License-Identifier: Apache-2.0

set -eu

CAPATH=$1; shift
TRUSTSTORE=$1; shift
TRUSTSTORE_PASSWORD=$1; shift

if [ ! -d "${CAPATH}" ]; then
    echo "${CAPATH} is not a directory"
    exit 1
fi

# Seed the truststore with the JRE default CAs so that publicly trusted
# certificates (Let's Encrypt, DigiCert, …) remain valid alongside any
# custom CA certificates added below.
DEFAULT_CACERTS="${JAVA_HOME}/lib/security/cacerts"
if [ -f "${DEFAULT_CACERTS}" ]; then
    echo "Seeding truststore from JRE default CAs: ${DEFAULT_CACERTS}"
    cp "${DEFAULT_CACERTS}" "${TRUSTSTORE}"
    # The JRE ships cacerts with the well-known password "changeit"; re-key if
    # the requested password differs so subsequent keytool calls succeed.
    if [ "${TRUSTSTORE_PASSWORD}" != "changeit" ]; then
        keytool -storepasswd -keystore "${TRUSTSTORE}" \
            -storepass changeit -new "${TRUSTSTORE_PASSWORD}"
    fi
else
    echo "WARNING: JRE default cacerts not found at ${DEFAULT_CACERTS}, starting with empty truststore"
fi

certs=$(find ${CAPATH} -maxdepth 1 -type f -iname '*.crt' -o -iname '*.pem')

for cert in $certs; do
    name=$(basename ${cert%.*})
    echo "import $cert into $TRUSTSTORE with alias $name"
    keytool -import -noprompt -trustcacerts -alias "$name" -file $cert -storetype JKS -keystore $TRUSTSTORE -storepass $TRUSTSTORE_PASSWORD
done

# --- Client keystore (mTLS) ---
KEYSTORE="${KEYSTORE_PATH:-}"
KEYSTORE_PASS="${KEYSTORE_PASSWORD:-}"
KEYSTORE_TYPE_VAL="${KEYSTORE_TYPE:-PKCS12}"

if [ -z "${KEYSTORE}" ] && [ -d "/app/client-certs" ]; then
    KEYSTORE=$(find /app/client-certs -maxdepth 1 -type f \( -iname '*.p12' -o -iname '*.pfx' \) 2>/dev/null | head -1)
fi

if [ -n "${KEYSTORE}" ] && [ -f "${KEYSTORE}" ]; then
    echo "Configuring client keystore: ${KEYSTORE} (type: ${KEYSTORE_TYPE_VAL})"
    export JVM_ARGS_EXTRA="${JVM_ARGS_EXTRA} -Djavax.net.ssl.keyStore=${KEYSTORE} -Djavax.net.ssl.keyStorePassword=${KEYSTORE_PASS} -Djavax.net.ssl.keyStoreType=${KEYSTORE_TYPE_VAL}"
fi

exec "$@"
