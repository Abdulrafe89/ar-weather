plugins {
    id("com.android.application")
}

android {
    namespace = "com.arweather.app"
    compileSdk = 36

    androidResources {
        noCompress += "mp4"
    }

    defaultConfig {
        applicationId = "com.arweather.app"
        minSdk = 23
        targetSdk = 35
        versionCode = 2
        versionName = "1.1"
        buildConfigField("boolean", "LIVE_ADS_ENABLED", "false")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        debug {
            buildConfigField("String", "BANNER_AD_UNIT_ID", "\"ca-app-pub-3940256099942544/9214589741\"")
        }
        release {
            buildConfigField("String", "BANNER_AD_UNIT_ID", "\"ca-app-pub-3623342651765000/6961848683\"")
            buildConfigField("boolean", "LIVE_ADS_ENABLED", "false")
        }
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("com.google.android.gms:play-services-ads:24.9.0")
    implementation("com.google.android.ump:user-messaging-platform:4.0.0")
}
