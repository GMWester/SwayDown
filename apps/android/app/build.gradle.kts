import groovy.json.JsonSlurper

plugins { id("com.android.application") }

val version = (JsonSlurper().parse(rootProject.file("../../package.json")) as Map<*, *>)["version"] as String

android {
    namespace = "io.github.gmwester.swaydown"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        // An app of its own, next to which the real one can be installed later.
        applicationId = "io.github.gmwester.swaydown.test"
        minSdk = 26
        targetSdk = 37
        versionCode = 1
        versionName = version
    }
    signingConfigs {
        // Anybody can see this key. The real app gets one that is kept secret.
        create("test") {
            storeFile = rootProject.file("test.keystore")
            storePassword = "swaydown"
            keyAlias = "test"
            keyPassword = "swaydown"
        }
    }
    buildTypes { release { signingConfig = signingConfigs["test"] } }
    // One file per kind of processor: the engine is nearly all of it.
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "x86_64")
            isUniversalApk = false
        }
    }
    // Half the size to download.
    packaging { jniLibs { useLegacyPackaging = true } }
}

dependencies {
    implementation("org.mozilla.geckoview:geckoview:162.0.20261218144139")
    implementation("androidx.activity:activity:1.13.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation(localGroovy())
}
