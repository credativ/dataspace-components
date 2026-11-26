## External Documentation

*   **Eclipse Dataspace Components (EDC) - Identity Hub**: For more details on the Identity Hub and its role in managing Verifiable Credentials, refer to the official GitHub repository: [https://github.com/eclipse-edc/IdentityHub](https://github.com/eclipse-edc/IdentityHub)
*   **General Eclipse Dataspace Components (EDC) Documentation**: An overview of the entire EDC framework can be found here: [https://projects.eclipse.org/projects/technology.edc/](https://projects.eclipse.org/projects/technology.edc/)

## Building

To build the executable JAR for the issuer service, run the following command from the `Connector` root directory:

```bash
./gradlew clean issuerservice:build
```

This will produce the file `issuerservice/build/libs/issuerservice.jar`.

## Running the Service

The service can be run using either Docker or by executing the JAR file directly. In both cases, configuration is primarily handled through environment variables.

### Using Docker

1.  **Build the JAR** as described above.
2.  **Build the Docker image**. From the project root directory, run (the build context is
    `connector`, matching the Dockerfile's `COPY issuerservice/build/...` paths; the
    repository root is passed as named context `repo` for `LICENSE` and `NOTICE.md`):
    ```bash
    docker build --build-context repo=. -t issuerservice:latest -f connector/issuerservice/src/main/docker/Dockerfile connector
    ```
3.  **Run the Docker container** with the required environment variables:
    ```bash
    docker run -p 10010:10010 -p 10011:10011 -p 10012:10012 -p 10013:10013 -p 10014:10014 -p 10015:10015 
      -e EDC_FS_CONFIG=<path_to_properties_file> 
      # ... other environment variables ...
      issuerservice:latest
    ```

### Manual Execution

You can run the service directly using `java`. You must provide the configuration, either through a properties file or environment variables.

```bash
java -Dedc.fs.config=/path/to/configuration.properties -jar connector/issuerservice/build/libs/issuerservice.jar
```

## Configuration

The service is configured using environment variables. The following table lists the available parameters as defined in the `Dockerfile`.

| Environment Variable                    | Description                                                                                             | Default Value                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `WEB_HTTP_PORT`                         | Main port for the standard API endpoints.                                                               | `10010`                                       |
| `WEB_HTTP_PATH`                         | Path for the main API.                                                                                  | `/api`                                        |
| `WEB_HTTP_STS_PORT`                     | Port for the Secure Token Service (STS) API.                                                            | `10011`                                       |
| `WEB_HTTP_STS_PATH`                     | Path for the STS API.                                                                                   | `/api/sts`                                    |
| `WEB_HTTP_ISSUANCE_PORT`                | Port for the credential issuance API.                                                                   | `10012`                                       |
| `WEB_HTTP_ISSUANCE_PATH`                | Path for the credential issuance API.                                                                   | `/api/issuance`                               |
| `WEB_HTTP_ISSUERADMIN_PORT`             | Port for the issuer administration API.                                                                 | `10013`                                       |
| `WEB_HTTP_ISSUERADMIN_PATH`             | Path for the issuer administration API.                                                                 | `/api/admin`                                  |
| `WEB_HTTP_VERSION_PORT`                 | Port for the well-known version and discovery endpoint.                                                 | `10014`                                       |
| `WEB_HTTP_VERSION_PATH`                 | Path for the version endpoint.                                                                          | `/.well-known/api`                            |
| `WEB_HTTP_IDENTITY_PORT`                | Port for the Identity Hub API.                                                                          | `10015`                                       |
| `WEB_HTTP_IDENTITY_PATH`                | Path for the Identity Hub API.                                                                          | `/api/identity`                               |
| `EDC_IAM_DID_WEB_USE_HTTPS`             | If `true`, forces the use of HTTPS for `did:web` resolution.                                            | `false`                                       |
| `EDC_IH_API_SUPERUSER_KEY`              | The API key for the superuser, in the format `<username>:<password>`. Used for initial setup/admin.         | `c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo=` (super-user:super-secret-key) |
| `EDC_ISSUER_STATUSLIST_SIGNING_KEY_ALIAS` | The alias of the key in the keystore used to sign credential status lists.                              | `signing-key-alias`                           |
| `JVM_ARGS`                              | Default JVM arguments, including path to configuration file and SSL trust store.                        | `-Dedc.fs.config=/app/configuration.properties ...` |
| `JVM_ARGS_EXTRA`                        | Extra JVM arguments to be appended.                                                                     | `""`                                          |
| `EDC_ARGS`                              | Arguments passed to the EDC runtime on startup.                                                         | `""`                                          |
