import groovy.json.JsonSlurper

plugins { id("com.android.application") }

/** With -Preal it is the app people keep. Without, it is the test app, which can be installed beside it. */
val real = providers.gradleProperty("real").isPresent
// Both can be built one after the other.
if (real) layout.buildDirectory = file("build-real")

val version = (JsonSlurper().parse(rootProject.file("../../package.json")) as Map<*, *>)["version"] as String

android {
    namespace = "io.github.gmwester.swaydown"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = if (real) "io.github.gmwester.swaydown" else "io.github.gmwester.swaydown.test"
        minSdk = 26
        // Android 17 is stricter about sound in the background with apps made for it.
        targetSdk = 36
        // One more with every version somebody gets to install.
        versionCode = 4
        versionName = version
    }
    signingConfigs {
        // Anybody can see this key. The real app's is kept secret: see tools/android/sign.sh.
        create("test") {
            storeFile = rootProject.file("test.keystore")
            storePassword = "swaydown"
            keyAlias = "test"
            keyPassword = "swaydown"
        }
    }
    buildTypes { release { signingConfig = if (real) null else signingConfigs["test"] } }
    sourceSets["main"].res.directories += "src/named/${if (real) "real" else "test"}"
    // One file per kind of processor: the engine is nearly all of it.
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "x86_64")
            isUniversalApk = false
        }
    }
    lint {
        textReport = true
        // Some parts of the libraries may change with their next version. Which version it is, is said below.
        disable += "UnsafeOptInUsageError"
    }
    // Half the size to download.
    packaging { jniLibs { useLegacyPackaging = true } }
    // By itself it would leave out every folder whose name begins with "_". uBlock Origin has one.
    androidResources { ignoreAssetsPattern = "!.git" }
}

dependencies {
    implementation("org.mozilla.geckoview:geckoview:162.0.20261218144139")
    implementation("androidx.activity:activity:1.13.1")
    implementation("androidx.media3:media3-session:1.11.2")
    implementation("androidx.media3:media3-exoplayer:1.11.2")
    implementation("androidx.media3:media3-ui:1.11.2")
    implementation("androidx.recyclerview:recyclerview:1.4.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation(localGroovy())
}

// Without these it would open YouTube with nothing added, and nobody would notice before using it.
val parts = files(
    "src/main/assets/extensions/swaydown/manifest.json",
    "src/main/assets/extensions/ublock/manifest.json",
    "src/main/assets/programs/yt-dlp",
    "src/main/jniLibs/arm64-v8a/libpython-run.so",
    "src/main/jniLibs/x86_64/libpython-run.so",
)
tasks.named("preBuild") {
    val missing = provider { parts.filterNot { it.exists() }.map { it.path } }
    doLast { check(missing.get().isEmpty()) { "Missing: ${missing.get()}. Run: npm run build:android" } }
}
