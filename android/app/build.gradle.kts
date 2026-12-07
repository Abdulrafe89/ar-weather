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
        versionCode = 1
        versionName = "1.0"
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
}
