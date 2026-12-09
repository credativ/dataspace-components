# SPDX-License-Identifier: Apache-2.0

FROM eclipse-temurin:17

ARG JAR=./issuerservice/build/libs/issuerservice.jar
ARG APP_USER=issuerservice
ARG APP_UID=10100

# Default credentials for superuser: c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo= => super-user:super-secret-key

ENV \
    WEB_HTTP_PORT=10010 \
    WEB_HTTP_PATH=/api \
    WEB_HTTP_STS_PORT=10011 \
    WEB_HTTP_STS_PATH=/api/sts \
    WEB_HTTP_ISSUANCE_PORT=10012 \
    WEB_HTTP_ISSUANCE_PATH=/api/issuance \
    WEB_HTTP_ISSUERADMIN_PORT=10013 \
    WEB_HTTP_ISSUERADMIN_PATH=/api/admin \
    WEB_HTTP_VERSION_PORT=10014 \
    WEB_HTTP_VERSION_PATH=/.well-known/api \
    WEB_HTTP_IDENTITY_PORT=10015 \
    WEB_HTTP_IDENTITY_PATH=/api/identity \
    EDC_IAM_DID_WEB_USE_HTTPS=false \
    EDC_IH_API_SUPERUSER_KEY=c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo= \
    EDC_ISSUER_STATUSLIST_SIGNING_KEY_ALIAS=signing-key-alias \
    JVM_ARGS="-Dedc.fs.config=/app/configuration.properties -Djava.security.egd=file:/dev/urandom -Djavax.net.ssl.trustStore=/tmp/truststore.jks -Djavax.net.ssl.trustStorePassword=changeit" \
    OTEL_AGENT_ARGS="-javaagent:/app/opentelemetry-javaagent.jar" \
    JVM_ARGS_EXTRA="" \
    EDC_ARGS=""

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

RUN mkdir /app/cacerts

COPY keytool-generator.sh .
COPY ${JAR} edc-runtime.jar
COPY issuerservice/build/otel/opentelemetry-javaagent.jar /app/opentelemetry-javaagent.jar

# Ship the Apache-2.0 license and NOTICE with the image. The files live in
# the repository root, outside this build context: pass it as the named
# context "repo" (docker build --build-context repo=. ...).
COPY --from=repo LICENSE NOTICE.md /licenses/
LABEL org.opencontainers.image.licenses="Apache-2.0"

HEALTHCHECK NONE

ENTRYPOINT [ "/app/keytool-generator.sh", "/app/cacerts", "/tmp/truststore.jks", "changeit" ]
CMD [ "sh", "-c", "exec java $JVM_ARGS $OTEL_AGENT_ARGS $JVM_ARGS_EXTRA -jar edc-runtime.jar $EDC_ARGS"]
