package com.vocanote

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.modules.network.OkHttpClientProvider
import java.util.concurrent.TimeUnit

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
          add(WebViewIsolationPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    // React Native's HTTP client has no timeouts or pings, so a connection
    // that died while the phone was offline stays in the pool and every later
    // request to that server hangs until the app restarts. HTTP/2 pings find
    // such connections within seconds and drop them.
    OkHttpClientProvider.setOkHttpClientFactory {
      OkHttpClientProvider.createClientBuilder(applicationContext)
        .pingInterval(5, TimeUnit.SECONDS)
        .build()
    }
    loadReactNative(this)
  }
}
