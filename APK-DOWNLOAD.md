# AR WEATHER APK kaise download karein

Is folder me Android wrapper aur GitHub Actions build workflow maujood hai. GitHub par source push hote hi workflow installable debug APK banata hai. APK GitHub me 14 din tak artifact ke roop me rahega.

## Phone se build (Android Studio/SDK install ki zaroorat nahi)

1. GitHub account banayein aur browser me naya repository ar-weather banayein. Public repository chunein, taaki Actions free usage ke saath seedha chale.
2. Termux me Git install karein: pkg install git
3. Is folder ko GitHub repository me push karein. Repository ke root me index.html, app.js, android/ aur chhupa hua .github/workflows/android-apk.yml sab hone chahiye. Termux commands:

    cd /storage/emulated/0/Download/ar-weather
    git init
    git add .
    git commit -m "Add AR WEATHER Android build"
    git branch -M main
    git remote add origin https://github.com/USERNAME/ar-weather.git
    git push -u origin main

   USERNAME ko apne GitHub username se badlein. GitHub password ke badle Personal Access Token maange to GitHub Settings > Developer settings > Personal access tokens se token banayein; repository contents read/write access dein. Token ko kisi ke saath share na karein.

4. GitHub repository me Actions tab kholein. Build AR WEATHER APK run complete hone tak intezar karein.
5. Successful run kholein, neeche Artifacts me AR-WEATHER-APK tap karke ZIP download karein.
6. ZIP extract karke app-debug.apk kholein, phir Android ke install confirmation ko accept karein. Agar Android pooche, browser/file manager ke liye Allow from this source on karein.

APK ka exact cloud build output android/app/build/outputs/apk/debug/app-debug.apk hai. Local Android Studio/SDK setup nahi chahiye; GitHub account aur internet chahiye.

## Computer se local build

Windows, macOS, ya Linux computer par JDK 17, Android SDK Platform 36, Build Tools 36.0.0, Android Gradle Plugin 9.5.0 aur Gradle 9.6.0 install karein. Android Studio optional IDE hai. Terminal me android project folder khol kar gradle --no-daemon assembleDebug chalayein. Output android/app/build/outputs/apk/debug/app-debug.apk me milega.

GitHub workflow ka debug APK sideload/install ke liye hai. Ye Play Store release signing ke liye nahin hai.

## App updates without reinstalling the APK

The Android app opens the published AR WEATHER site at `https://abdulrafe89.github.io/ar-weather/` and keeps the APK's packaged site as an offline fallback. When this repository is pushed to the `main` branch, the GitHub Pages workflow publishes the new site. On the next app launch or refresh, the service worker checks the network for updated HTML, styles, scripts, and images, then reloads the app when its worker changes. You do not need to rebuild or reinstall the APK for website/theme changes.

The phone needs an internet connection to receive a published update. Changes that exist only in the local Termux folder are not public yet; push them to GitHub `main` so Pages can publish them. Android-native changes, such as permissions or the live wallpaper service, still require a new APK.


## AdMob setup status

The Android debug build uses Google's test banner unit so live impressions are not generated during testing. The production ad unit is configured for release builds, but live ad requests remain disabled until the app uses commercially licensed weather and radar data and the AdMob app is approved. User consent is requested through Google's UMP SDK before any ad request.

This GitHub Actions debug APK is signed with a temporary CI debug key. Installing a later build may require uninstalling the older APK first; uninstalling clears app-local settings and saved places.
