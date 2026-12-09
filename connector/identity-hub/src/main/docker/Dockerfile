# SPDX-License-Identifier: Apache-2.0

FROM eclipse-temurin:17

ARG JAR=./identity-hub/build/libs/identity-hub.jar
ARG APP_USER=identity-hub
ARG APP_UID=10100

# Default credentials for superuser: c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo= => super-user:super-secret-key

ENV \
    EDC_IH_IAM_ID=provider \
    EDC_IAM_DID_WEB_USE_HTTPS=false \
    EDC_IH_IAM_PUBLICKEY_ALIAS=local.public-key-alias \
    EDC_IH_API_SUPERUSER_KEY=c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo= \
    WEB_HTTP_PORT=7080 \
    WEB_HTTP_PATH="/api" \
    WEB_HTTP_IDENTITY_PORT=7081 \
    WEB_HTTP_IDENTITY_PATH="/api/identity" \
    WEB_HTTP_IDENTITY_AUTH_KEY="password" \
    WEB_HTTP_CREDENTIALS_PORT=7082 \
    WEB_HTTP_CREDENTIALS_PATH="/api/credentials" \
    WEB_HTTP_DID_PORT=7083 \
    WEB_HTTP_DID_PATH="/" \
    WEB_HTTP_STS_PORT=7084 \
    WEB_HTTP_STS_PATH="/api/sts" \
    EDC_IAM_STS_PRIVATEKEY_ALIAS="key-1" \
    EDC_IAM_STS_PUBLICKEY_ID="key-1" \
    EDC_MVD_CREDENTIALS_PATH="/etc/credentials/" \
    EDC_VAULT_HASHICORP_URL=http://localhost:8200 \
    EDC_VAULT_HASHICORP_TOKEN=changeit \
    EDC_DATASOURCE_DEFAULT_URL=jdbc:postgresql://host:5432/database?password=password&user=user \
    EDC_SQL_SCHEMA_AUTOCREATE=true \
    EDC_IAM_ACCESSTOKEN_JTI_VALIDATION=true \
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
COPY ${JAR} identity-hub.jar
COPY identity-hub/build/otel/opentelemetry-javaagent.jar /app/opentelemetry-javaagent.jar

# Ship the Apache-2.0 license and NOTICE with the image. The files live in
# the repository root, outside this build context: pass it as the named
# context "repo" (docker build --build-context repo=. ...).
COPY --from=repo LICENSE NOTICE.md /licenses/
LABEL org.opencontainers.image.licenses="Apache-2.0"

HEALTHCHECK NONE

ENTRYPOINT [ "/app/keytool-generator.sh", "/app/cacerts", "/tmp/truststore.jks", "changeit" ]
CMD [ "sh", "-c", "exec java $JVM_ARGS $OTEL_AGENT_ARGS $JVM_ARGS_EXTRA -jar identity-hub.jar $EDC_ARGS"]
