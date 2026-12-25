package com.sprixia.srimanawash

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

/**
 * Reads the QR on a membership card with Google's own scanner screen (Play services). The camera
 * is used by that screen, never by this app, so the app asks for no camera permission.
 */
class CardScannerModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName(): String = "CardScanner"

  /** The QR's text; null when the person closed the scanner. Rejects when the phone can't scan. */
  @ReactMethod
  fun scan(promise: Promise) {
    val activity = currentActivity
    if (activity == null) {
      promise.reject("no_activity", "The app isn't open.")
      return
    }
    activity.runOnUiThread {
      try {
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build()
        GmsBarcodeScanning.getClient(activity, options)
          .startScan()
          .addOnSuccessListener { promise.resolve(it.rawValue) }
          .addOnCanceledListener { promise.resolve(null) }
          .addOnFailureListener { promise.reject("scan_failed", it) }
      } catch (e: Exception) {
        promise.reject("scan_failed", e)
      }
    }
  }
}

class CardScannerPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(CardScannerModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
