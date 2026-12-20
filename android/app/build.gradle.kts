plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val ksPath: String? = System.getenv("KEYSTORE_PATH")

// The calculator page at the repository root (served by GitHub Pages) is the app UI.
// Only the web files are copied into the APK assets.
val webDir = layout.buildDirectory.dir("generated/web")
val copyWeb by tasks.registering(Copy::class) {
    from(rootProject.projectDir.parentFile) { include("index.html", "ocr.js", "ages.js", "app.js") }
    into(webDir)
}

android {
    namespace = "org.nescionesum.acidbase"
    compileSdk = 34

    defaultConfig {
        applicationId = "org.nescionesum.acidbase"
        minSdk = 26
        targetSdk = 34
        val build = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionCode = build
        versionName = "1.1.$build"
        // 64-bit ARM only: every current phone (Pixel/GrapheneOS included). Drops the OCR native
        // libraries for other processor types, roughly halving the APK.
        ndk { abiFilters += listOf("arm64-v8a") }
    }

    signingConfigs {
        if (ksPath != null) {
            create("release") {
                storeFile = file(ksPath)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")?.takeIf { it.isNotBlank() } ?: "acidbase"
                keyPassword = System.getenv("KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = if (ksPath != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    sourceSets {
        getByName("main") { assets.srcDir(webDir) }
    }
}

tasks.named("preBuild") { dependsOn(copyWeb) }

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.2")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("com.google.android.material:material:1.12.0")
    // Bundled on-device OCR model: works offline, no Google Play Services needed.
    implementation("com.google.mlkit:text-recognition:16.0.1")
}
