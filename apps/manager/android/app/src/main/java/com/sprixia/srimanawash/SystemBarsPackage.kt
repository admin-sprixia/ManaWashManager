package com.sprixia.srimanawash

import android.graphics.Color
import android.os.Build
import androidx.core.view.WindowCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

/** Colours the phone's bottom bar like the screen above it (see src/utils/systemBars.ts). */
class SystemBarsModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName(): String = "SystemBars"

  @ReactMethod
  fun setNavigationBar(color: String, darkButtons: Boolean) {
    // Older phones can't draw dark buttons on a light bar, so there it stays black.
    if (darkButtons && Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val activity = currentActivity ?: return
    activity.runOnUiThread {
      val window = activity.window
      window.navigationBarColor = Color.parseColor(color)
      WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = darkButtons
    }
  }
}

class SystemBarsPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(SystemBarsModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
