// The engine is compiled with a newer Kotlin than the Android plugin brings along.
buildscript { dependencies { classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.5.0") } }

plugins { id("com.android.application") version "9.5.3" apply false }
