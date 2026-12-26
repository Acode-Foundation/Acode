import groovy.json.JsonSlurper
import java.io.File

plugins {
    alias(libs.plugins.android.application)
}

val acode = file("../../../package.json").parseJsonObject()
val ads = file("../../../ads.json").parseJsonObject().jsonObject("android")!!
val selectedEdition = mapOf(
    "com.foxdebug.acode" to "paid",
    "com.foxdebug.acodefree" to "free"
)[acode["androidPackageId"] as String]
    ?: throw GradleException("Set package.json androidPackageId to com.foxdebug.acode (paid) or com.foxdebug.acodefree (free).")

android {
    //this is not package name do not change
    namespace = "com.foxdebug.acode"
    compileSdk = 37
    buildToolsVersion = "36.0.0"
    defaultConfig {
        minSdk = 26
        targetSdk = 37
        versionCode = (acode["versionCode"] as Number).toInt()
        versionName = acode["version"] as String
    }
    flavorDimensions += listOf("edition", "channel")
    productFlavors {
        create("paid") {
            dimension = "edition"
            applicationId = "com.foxdebug.acode"
        }
        create("free") {
            dimension = "edition"
            applicationId = "com.foxdebug.acodefree"
        }
        create("store") {
            dimension = "channel"
            buildConfigField("boolean", "FDROID", "false")
        }
        create("fdroid") {
            dimension = "channel"
            buildConfigField("boolean", "FDROID", "true")
        }
    }
    buildFeatures {
        buildConfig = true
        resValues = true
    }
    signingConfigs {
        create("release")
        val configFile = file("../../../build.json")
        if (configFile.exists()) {
            val signingConfigurations = configFile.parseJsonObject().jsonObject("android")
            listOf("debug", "release").forEach { type ->
                val config = signingConfigurations?.jsonObject(type) ?: return@forEach
                val keystore = config["keystore"] as? String ?: return@forEach
                getByName(type) {
                    storeFile = if (File(keystore).isAbsolute) file(keystore) else file("../../../$keystore")
                    storePassword = config["storePassword"] as? String
                    keyAlias = config["alias"] as? String
                    keyPassword = config["password"] as? String
                    (config["keystoreType"] as? String)?.takeIf { it.isNotBlank() }?.let { storeType = it }
                }
            }
        }
    }
    buildTypes {
        getByName("debug") {
            isDebuggable = true
            manifestPlaceholders["admobAppId"] = ads.jsonObject("test")!!["appId"] as String
        }
        getByName("release") {
            manifestPlaceholders["admobAppId"] = ads.jsonObject("production")!!["appId"] as String
            isMinifyEnabled = true
            isShrinkResources = true
            if (signingConfigs.getByName("release").storeFile != null) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
        resources {
            pickFirsts += "META-INF/versions/9/OSGI-INF/MANIFEST.MF"
        }
    }
    testOptions {
        unitTests.isIncludeAndroidResources = true
    }
}

configurations.configureEach {
    exclude(module = "commons-logging")
    exclude(group = "org.bouncycastle", module = "bcprov-jdk15on")
    exclude(group = "org.bouncycastle", module = "bcpkix-jdk15on")
    exclude(group = "org.bouncycastle", module = "bcpkix-jdk18on")
    exclude(group = "org.bouncycastle", module = "bcprov-jdk18on")
}

dependencies {
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.core)
    implementation(libs.androidx.core.google.shortcuts)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.documentfile)
    implementation(libs.androidx.security.crypto)
    implementation(libs.androidx.webkit)
    implementation(libs.bouncycastle.bcpkix)
    implementation(libs.bouncycastle.bcprov)
    implementation(libs.commons.codec)
    implementation(libs.commons.io)
    implementation(libs.commons.net)
    implementation(libs.java.websocket)
    implementation(libs.maverick.synergy.client)
    implementation(libs.nanohttpd)
    implementation(libs.okhttp)
    implementation(project(":proot"))

    //check product flavours
    "freeImplementation"(libs.play.services.ads)
    "freeImplementation"(libs.user.messaging.platform)
    "storeImplementation"(libs.billing.client)
    "storeImplementation"(libs.play.review)
    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
}

// Robolectric's own Maven fetcher fails on hosted CI runners; let Gradle resolve the
// android-all jars (one per @Config sdk) and run Robolectric offline against them.
// Each version gets its own configuration so Gradle doesn't collapse them to the newest.
val robolectricRuntime = listOf("9-robolectric-4913185-2-i7", "10-robolectric-5803371-i7").map { version ->
    configurations.detachedConfiguration(
        dependencies.create("org.robolectric:android-all-instrumented:$version"),
    ).apply { isTransitive = false }
}

val syncRobolectricRuntime by tasks.registering(Sync::class) {
    from(robolectricRuntime)
    into(layout.buildDirectory.dir("robolectric"))
}

tasks.withType<Test>().configureEach {
    dependsOn(syncRobolectricRuntime)
    systemProperty("robolectric.offline", "true")
    systemProperty("robolectric.dependency.dir", layout.buildDirectory.dir("robolectric").get().asFile.absolutePath)
}

val verifyFdroidWebBundle = tasks.register("verifyFdroidWebBundle") {
    val bundle = layout.projectDirectory.dir("src/main/assets/bundle").asFile
    // Native unit tests also run preBuild on checkouts without web assets.
    onlyIf { bundle.exists() }
    doLast {
        val entry = bundle.resolve("build/main.js")
        val marker = "/* Acode F-Droid */".toByteArray()
        val fdroid = entry.isFile && entry.inputStream().use { it.readNBytes(marker.size).contentEquals(marker) }
        if (!fdroid || bundle.resolve("preinstalled").exists()) {
            throw GradleException("Invalid F-Droid web assets. Rebuild for fdroid without --skip-web.")
        }
    }
}

androidComponents {
    beforeVariants(selector().all()) { variant ->
        variant.enable = variant.productFlavors.first { it.first == "edition" }.second == selectedEdition
    }
    onVariants(selector().withFlavor("channel" to "fdroid")) { variant ->
        variant.lifecycleTasks.registerPreBuild(verifyFdroidWebBundle)
    }
}

@Suppress("UNCHECKED_CAST")
fun File.parseJsonObject(): Map<String, Any> = JsonSlurper().parse(this) as Map<String, Any>

@Suppress("UNCHECKED_CAST")
fun Map<String, Any>.jsonObject(key: String): Map<String, Any>? = this[key] as? Map<String, Any>
