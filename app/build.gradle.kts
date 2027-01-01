plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.sakura.bangumi"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.sakura.bangumi"
        minSdk = 26
        targetSdk = 35
        versionCode = 21
        versionName = "2.0.1"
    }

    val ksFilePath = System.getenv("SIGNING_KEYSTORE_FILE")
    val ksStorePass = System.getenv("SIGNING_STORE_PASSWORD")
    val ksKeyAlias = System.getenv("SIGNING_KEY_ALIAS")
    val ksKeyPass = System.getenv("SIGNING_KEY_PASSWORD")
    val hasFixedSigning = !ksFilePath.isNullOrBlank() &&
        !ksStorePass.isNullOrBlank() &&
        !ksKeyAlias.isNullOrBlank() &&
        !ksKeyPass.isNullOrBlank() &&
        file(ksFilePath).exists()

    signingConfigs {
        if (hasFixedSigning) {
            create("fixed") {
                storeFile = file(ksFilePath!!)
                storePassword = ksStorePass
                keyAlias = ksKeyAlias
                keyPassword = ksKeyPass
            }
        }
    }

    buildTypes {
        debug {
            if (hasFixedSigning) {
                signingConfig = signingConfigs.getByName("fixed")
            }
        }
        release {
            if (hasFixedSigning) {
                signingConfig = signingConfigs.getByName("fixed")
            }
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.2")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
