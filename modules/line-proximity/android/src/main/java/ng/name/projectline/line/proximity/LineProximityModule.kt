package ng.name.projectline.line.proximity

import android.content.Context
import android.os.PowerManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Turns the screen off and locks the touch screen while the phone is held to the ear during a call.
 * This is Android's own "proximity screen off" wake lock, the same thing the phone app uses.
 * On a phone without a proximity sensor, enable() simply returns false and nothing changes.
 */
class LineProximityModule : Module() {
  private var lock: PowerManager.WakeLock? = null

  private fun power(): PowerManager? {
    val context: Context? = appContext.reactContext
    return context?.getSystemService(Context.POWER_SERVICE) as? PowerManager
  }

  private fun release() {
    val held = lock
    if (held != null && held.isHeld) {
      held.release()
    }
  }

  override fun definition() = ModuleDefinition {
    Name("LineProximity")

    Function("isSupported") {
      val pm = power()
      pm != null && pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)
    }

    Function("enable") {
      val pm = power()
      if (pm == null || !pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
        false
      } else {
        val wake = lock ?: pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "line:proximity")
        wake.setReferenceCounted(false)
        lock = wake
        if (!wake.isHeld) {
          wake.acquire(MAX_HOLD_MS)
        }
        true
      }
    }

    Function("disable") {
      release()
    }

    OnDestroy {
      release()
    }
  }

  companion object {
    // Safety net: never hold the lock longer than a very long call.
    private const val MAX_HOLD_MS = 3L * 60L * 60L * 1000L
  }
}
