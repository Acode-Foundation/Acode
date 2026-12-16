# Keep Acode classes
-keep class com.foxdebug.acode.runtime.** { *; }

# Services are registered by type in ServiceRegistry, but a few of them dispatch
# actions by method name through reflection (e.g. Ftp.execute() uses
# getClass().getDeclaredMethod(action, JSONArray, Callback)).
# Without keeping the members, R8 strips methods such as connect()/listDirectory()
# and those calls fail at runtime with NoSuchMethodException.
-keep public class * extends com.foxdebug.acode.runtime.Service { *; }

# WebView JS bridge methods are invoked by name from JavaScript.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# BuildInfo resolves the app BuildConfig and its fields reflectively.
-keep class **.BuildConfig { *; }

# maverick-synergy (SSH/SFTP) references java.lang.management from
# Utils.generateThreadDump(), which does not exist on Android. That method is
# never reached on Android, so ignore the missing Java SE classes.
-dontwarn java.lang.management.**

# Tink (via androidx.security-crypto) references compile-time-only Error Prone
# annotations. The store flavor gets them through Play services; F-Droid does not.
-dontwarn com.google.errorprone.annotations.**

# Room instantiates generated databases (e.g. WorkManager's WorkDatabase_Impl,
# pulled in by play-services-ads) reflectively. The consumer rule shipped with
# Room 2.2.x keeps only the class, so R8 full mode strips its constructor.
-keep class * extends androidx.room.RoomDatabase { <init>(); }

# Keep Javascript Interface attributes
-keepattributes *Annotation*,EnclosingMethod,InnerClasses,Signature

# Bouncy Castle dynamically loads algorithm implementations via reflection.
-keep class org.bouncycastle.** { *; }
# Maverick instantiates SSH policies through reflection in SshContext.getPolicy().
-keep,allowobfuscation class com.sshtools.common.**Policy {
    public <init>();
}