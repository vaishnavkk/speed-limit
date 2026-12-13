plugins {
    kotlin("jvm")
    kotlin("plugin.serialization")
}
repositories { mavenCentral() }
dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    testImplementation(kotlin("test"))
}
kotlin { jvmToolchain(17) }
tasks.test { useJUnitPlatform() }

tasks.register<JavaExec>("coverageReport") {
    group = "reporting"
    description = "Writes data/build/limit_coverage.txt from segments.jsonl and kerala_lmv.json"
    classpath = sourceSets["main"].runtimeClasspath
    mainClass.set("com.speedlimit.core.CoverageMain")
    workingDir = rootProject.projectDir
}
