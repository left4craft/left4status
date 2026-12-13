import org.gradle.api.tasks.testing.Test

subprojects {
    apply(plugin = "java")
    group = "org.left4craft"
    version = "3.0.0"
    repositories {
        mavenCentral()
        maven("https://repo.papermc.io/repository/maven-public/")
    }
    extensions.configure<JavaPluginExtension> {
        toolchain.languageVersion.set(JavaLanguageVersion.of(25))
    }
    dependencies {
        "testImplementation"("org.junit.jupiter:junit-jupiter:5.13.4")
        "testRuntimeOnly"("org.junit.platform:junit-platform-launcher:1.13.4")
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
        "compileOnly"("com.google.code.gson:gson:2.13.2")
        "testImplementation"("com.google.code.gson:gson:2.13.2")
    }
}
project(":paper") {
    dependencies { "compileOnly"("io.papermc.paper:paper-api:26.2.build.112-stable") }
}
project(":velocity") {
    dependencies {
        val api = "com.velocitypowered:velocity-api:4.0.0"
        "compileOnly"(api)
        "annotationProcessor"(api)
    }
}
