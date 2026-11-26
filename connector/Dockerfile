# SPDX-License-Identifier: Apache-2.0

FROM eclipse-temurin:17

ARG JAR=./edc-connector/build/libs/connector.jar
ARG APP_USER=edc-connector
ARG APP_UID=10100

ENV EDC_PARTICIPANT_ID=provider \
    EDC_DSP_CALLBACK_ADDRESS=http://localhost:19194/protocol \
    WEB_HTTP_PORT=19191 \
    WEB_HTTP_PATH=/api \
    WEB_HTTP_MANAGEMENT_PORT=19193 \
    WEB_HTTP_MANAGEMENT_PATH=/management \
    WEB_HTTP_PROTOCOL_PORT=19194 \
    WEB_HTTP_PROTOCOL_PATH=/protocol \
    EDC_TRANSFER_PROXY_TOKEN_SIGNER_PRIVATEKEY_ALIAS=private-key \
    EDC_TRANSFER_PROXY_TOKEN_VERIFIER_PUBLICKEY_ALIAS=public-key \
    WEB_HTTP_PUBLIC_PORT=19291 \
    WEB_HTTP_PUBLIC_PATH=/public \
    WEB_HTTP_CONTROL_PORT=19192 \
    WEB_HTTP_CONTROL_PATH=/control \
    EDC_DATAPLANE_API_PUBLIC_BASEURL=http://localhost:19291/public \
    JVM_ARGS="-Dedc.fs.config=/app/configuration.properties -Djava.security.egd=file:/dev/urandom -Djavax.net.ssl.trustStore=/tmp/truststore.jks -Djavax.net.ssl.trustStorePassword=changeit" \
    OTEL_AGENT_ARGS="-javaagent:/app/opentelemetry-javaagent.jar" \
    JVM_ARGS_EXTRA="" \
    EDC_ARGS="" \
    KEYSTORE_PATH="" \
    KEYSTORE_PASSWORD="" \
    KEYSTORE_TYPE="PKCS12"

RUN addgroup --system "$APP_USER"

RUN adduser \
     --shell /sbin/nologin \
     --disabled-password \
     --gecos "" \
     --ingroup "$APP_USER" \
     --no-create-home \
     --uid "$APP_UID" \
     "$APP_USER"

USER "$APP_USER"
WORKDIR /app

RUN mkdir /app/cacerts && mkdir /app/client-certs

COPY keytool-generator.sh .
COPY ${JAR} edc-runtime.jar
COPY edc-connector/build/otel/opentelemetry-javaagent.jar /app/opentelemetry-javaagent.jar

# Ship the Apache-2.0 license and NOTICE with the image. The files live in
# the repository root, outside this build context: pass it as the named
# context "repo" (docker build --build-context repo=. ...).
COPY --from=repo LICENSE NOTICE.md /licenses/
LABEL org.opencontainers.image.licenses="Apache-2.0"

HEALTHCHECK NONE

ENTRYPOINT [ "/app/keytool-generator.sh", "/app/cacerts", "/tmp/truststore.jks", "changeit" ]
CMD [ "sh", "-c", "exec java $JVM_ARGS $OTEL_AGENT_ARGS $JVM_ARGS_EXTRA -jar edc-runtime.jar $EDC_ARGS"]
