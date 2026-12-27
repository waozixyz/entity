#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../ziran/ziran"
app=../../waozi/entity
ZIRAN_ANDROID_MANIFEST="$app/android/manifest.xml" \
ZIRAN_ANDROID_PACKAGE=xyz.waozi.entity \
ZIRAN_ANDROID_APK="$app/build/entity.apk" \
    android/build.sh "${1:-build}" "$app/app.tsx"
