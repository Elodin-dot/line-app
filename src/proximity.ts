/**
 * Screen off at the ear. The native part is modules/line-proximity (Android only).
 * If it is missing (an older build) or the phone has no sensor, everything here quietly does nothing.
 */
import { requireOptionalNativeModule } from 'expo';

interface LineProximityNative {
  isSupported(): boolean;
  enable(): boolean;
  disable(): void;
}

const native = requireOptionalNativeModule<LineProximityNative>('LineProximity');

/** Turns "screen off when the phone is at the ear" on or off. Returns whether it is now on. */
export function setProximityScreenOff(on: boolean): boolean {
  try {
    if (!native) return false;
    if (on) return native.enable();
    native.disable();
    return false;
  } catch {
    return false;
  }
}
