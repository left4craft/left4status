import org.gradle.api.tasks.testing.Test

subprojects {
    apply(plugin = "java")
    group = "org.left4craft"
    version = "3.0.0"
    repositories {
        mavenCentral()
        // Only for what Central doesn't have, so that neither can pass off its own copy of the other's libraries.
        exclusiveContent {
            forRepository { maven("https://repo.papermc.io/repository/maven-public/") }
            filter {
                includeGroupAndSubgroups("io.papermc"); includeGroupAndSubgroups("com.velocitypowered")
                includeGroup("com.mojang"); includeGroup("net.md-5")
            }
        }
    }
    extensions.configure<JavaPluginExtension> {
        toolchain.languageVersion.set(JavaLanguageVersion.of(25))
    }
    dependencies {
        "testImplementation"(rootProject.libs.junit.jupiter)
        "testRuntimeOnly"(rootProject.libs.junit.launcher)
    }
    tasks.withType<Test>().configureEach { useJUnitPlatform() }
    tasks.withType<JavaCompile>().configureEach { options.encoding = "UTF-8" }
    if (name != "common") {
        extensions.configure<SourceSetContainer> {
            named("main") { java.srcDir(rootProject.file("common/src/main/java")) }
        }
        tasks.named<Jar>("jar") {
            archiveFileName.set("Left4Status-" + project.name.replaceFirstChar { it.uppercase() } + ".jar")
        }
    }
}
project(":common") {
    dependencies {
        "compileOnly"(rootProject.libs.gson)
        "testImplementation"(rootProject.libs.gson)
    }
}
project(":paper") {
    dependencies { "compileOnly"(rootProject.libs.paper.api) }
}
project(":velocity") {
    dependencies {
        val api = rootProject.libs.velocity.api
        "compileOnly"(api)
        "annotationProcessor"(api)
    }
}

// So that `./gradlew dependencies --write-locks` covers every subproject.
tasks.named("dependencies") { dependsOn(subprojects.map { "${it.path}:dependencies" }) }
