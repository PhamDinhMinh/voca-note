package com.vocanote

import androidx.webkit.Profile
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewFeature
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.ViewManager

/**
 * Lets trusted origins use cross-origin-isolated APIs (SharedArrayBuffer) in
 * the app's WebViews. Android WebView never isolates pages on its own, because
 * it has no renderer process isolation; AndroidX WebKit's allowlist opts chosen
 * origins in, and only pages that also send a Document-Isolation-Policy header
 * are affected. The VMS camera decoder needs this.
 */
class WebViewIsolationModule(context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  override fun getName() = "WebViewIsolation"

  /** Resolves false when this device's WebView does not support the allowlist. */
  @ReactMethod
  fun setAllowlist(origins: ReadableArray, promise: Promise) {
    val rules = (0 until origins.size()).mapNotNull { origins.getString(it) }.toSet()
    UiThreadUtil.runOnUiThread {
      try {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) ||
          !WebViewFeature.isFeatureSupported(WebViewFeature.CROSS_ORIGIN_ISOLATED_ALLOWLIST)
        ) {
          promise.resolve(false)
          return@runOnUiThread
        }
        ProfileStore.getInstance()
          .getOrCreateProfile(Profile.DEFAULT_PROFILE_NAME)
          .setCrossOriginIsolatedAllowlist(rules)
        promise.resolve(true)
      } catch (e: IllegalArgumentException) {
        promise.reject("E_BAD_ORIGIN", e.message, e)
      }
    }
  }
}

class WebViewIsolationPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(WebViewIsolationModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
