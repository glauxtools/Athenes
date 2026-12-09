import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Assinatura: android-web/keystore.properties (fora do Git) com storeFile, storePassword, keyAlias, keyPassword
val assinatura = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "online.glauxtools.athenes"
    compileSdk = 35

    defaultConfig {
        applicationId = "online.glauxtools.athenes"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "2.1.0"
        buildConfigField("String", "URL_SITE", "\"https://athenes.glauxtools.online/\"")
    }

    signingConfigs {
        if (assinatura.isNotEmpty()) {
            create("release") {
                storeFile = rootProject.file(assinatura.getProperty("storeFile"))
                storePassword = assinatura.getProperty("storePassword")
                keyAlias = assinatura.getProperty("keyAlias")
                keyPassword = assinatura.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (assinatura.isNotEmpty()) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.browser:browser:1.8.0")
}
