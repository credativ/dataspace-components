plugins {
    `java-library`
}

dependencies {
    implementation(libs.edc.web.spi)
    implementation(libs.jakarta.rsApi)
    implementation(libs.opentelemetry.api)
}
