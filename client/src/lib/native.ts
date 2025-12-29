/**
 * Native Platform Utilities for Capacitor
 * 
 * This module provides platform-specific functionality for the native iOS/Android apps
 * while gracefully falling back to web APIs when running in a browser.
 * 
 * IMPORTANT: This file is used by both web and native builds.
 * All Capacitor imports use dynamic loading to avoid breaking the web build.
 */

import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { PushNotifications } from '@capacitor/push-notifications';
import { App } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Keyboard } from '@capacitor/keyboard';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

// Platform detection
export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // 'ios', 'android', or 'web'
export const isIOS = platform === 'ios';
export const isAndroid = platform === 'android';
export const isWeb = platform === 'web';

/**
 * Secure Storage - Uses Capacitor Preferences on native, localStorage on web
 * 
 * ⚠️ SECURITY WARNING: @capacitor/preferences is NOT a secure keychain/keystore!
 * For production wallet apps, wallet private keys should use:
 * - iOS: Keychain Services (@nicklockwood/react-native-keychain or custom plugin)
 * - Android: EncryptedSharedPreferences or Android Keystore
 * 
 * This implementation is suitable for:
 * - Non-sensitive user preferences
 * - Session tokens (with short expiry)
 * - Cached data
 * 
 * NOT suitable for (in production):
 * - Wallet private keys
 * - Long-lived authentication secrets
 */
export const SecureStorage = {
  async get(key: string): Promise<string | null> {
    if (isNative) {
      const { value } = await Preferences.get({ key });
      return value;
    }
    return localStorage.getItem(key);
  },

  async set(key: string, value: string): Promise<void> {
    if (isNative) {
      await Preferences.set({ key, value });
    } else {
      localStorage.setItem(key, value);
    }
  },

  async remove(key: string): Promise<void> {
    if (isNative) {
      await Preferences.remove({ key });
    } else {
      localStorage.removeItem(key);
    }
  },

  async clear(): Promise<void> {
    if (isNative) {
      await Preferences.clear();
    } else {
      localStorage.clear();
    }
  },
};

/**
 * Push Notifications - Native only
 */
export const NativePush = {
  async register(): Promise<string | null> {
    if (!isNative) {
      console.log('[NativePush] Not on native platform, skipping registration');
      return null;
    }

    try {
      // Request permission
      const permStatus = await PushNotifications.requestPermissions();
      
      if (permStatus.receive === 'granted') {
        // Register with APNS/FCM
        await PushNotifications.register();
        
        // Return the token via listener
        return new Promise((resolve) => {
          PushNotifications.addListener('registration', (token) => {
            console.log('[NativePush] Registration token:', token.value);
            resolve(token.value);
          });
          
          PushNotifications.addListener('registrationError', (error) => {
            console.error('[NativePush] Registration error:', error);
            resolve(null);
          });
        });
      } else {
        console.log('[NativePush] Permission denied');
        return null;
      }
    } catch (error) {
      console.error('[NativePush] Error:', error);
      return null;
    }
  },

  addNotificationListener(callback: (notification: any) => void): void {
    if (!isNative) return;
    
    PushNotifications.addListener('pushNotificationReceived', callback);
  },

  addActionListener(callback: (action: any) => void): void {
    if (!isNative) return;
    
    PushNotifications.addListener('pushNotificationActionPerformed', callback);
  },
};

/**
 * Haptic Feedback - Native only
 */
export const NativeHaptics = {
  async impact(style: 'light' | 'medium' | 'heavy' = 'medium'): Promise<void> {
    if (!isNative) return;
    
    const impactStyle = {
      light: ImpactStyle.Light,
      medium: ImpactStyle.Medium,
      heavy: ImpactStyle.Heavy,
    }[style];
    
    await Haptics.impact({ style: impactStyle });
  },

  async notification(type: 'success' | 'warning' | 'error' = 'success'): Promise<void> {
    if (!isNative) return;
    
    // Map to impact styles since notification types may not be available
    const style = type === 'error' ? ImpactStyle.Heavy : 
                  type === 'warning' ? ImpactStyle.Medium : 
                  ImpactStyle.Light;
    await Haptics.impact({ style });
  },

  async vibrate(): Promise<void> {
    if (!isNative) return;
    await Haptics.vibrate();
  },
};

/**
 * App Lifecycle - Native only
 */
export const NativeApp = {
  addStateChangeListener(callback: (state: { isActive: boolean }) => void): void {
    if (!isNative) return;
    
    App.addListener('appStateChange', callback);
  },

  addBackButtonListener(callback: () => void): void {
    if (!isNative || !isAndroid) return;
    
    App.addListener('backButton', callback);
  },

  async exitApp(): Promise<void> {
    if (!isNative) return;
    await App.exitApp();
  },
};

/**
 * Keyboard - Native only
 */
export const NativeKeyboard = {
  addShowListener(callback: (info: { keyboardHeight: number }) => void): void {
    if (!isNative) return;
    Keyboard.addListener('keyboardWillShow', callback);
  },

  addHideListener(callback: () => void): void {
    if (!isNative) return;
    Keyboard.addListener('keyboardWillHide', callback);
  },

  async hide(): Promise<void> {
    if (!isNative) return;
    await Keyboard.hide();
  },
};

/**
 * Status Bar - Native only
 * Note: Style.Light = light icons (for dark backgrounds)
 *       Style.Dark = dark icons (for light backgrounds)
 */
export const NativeStatusBar = {
  async setLightIcons(): Promise<void> {
    if (!isNative) return;
    // Light icons on dark background (TalkOnce uses dark theme)
    await StatusBar.setStyle({ style: Style.Light });
  },

  async setDarkIcons(): Promise<void> {
    if (!isNative) return;
    // Dark icons on light background
    await StatusBar.setStyle({ style: Style.Dark });
  },

  async hide(): Promise<void> {
    if (!isNative) return;
    await StatusBar.hide();
  },

  async show(): Promise<void> {
    if (!isNative) return;
    await StatusBar.show();
  },
};

/**
 * Splash Screen - Native only
 */
export const NativeSplash = {
  async hide(): Promise<void> {
    if (!isNative) return;
    await SplashScreen.hide();
  },

  async show(): Promise<void> {
    if (!isNative) return;
    await SplashScreen.show();
  },
};

/**
 * Initialize native features when app starts
 */
export async function initializeNative(): Promise<void> {
  if (!isNative) {
    console.log('[Native] Running in web mode');
    return;
  }

  console.log(`[Native] Running on ${platform}`);

  try {
    // Hide splash screen after a short delay
    setTimeout(() => {
      NativeSplash.hide();
    }, 500);

    // Set status bar style (light icons on dark background)
    await NativeStatusBar.setLightIcons();

    // Register for push notifications
    const token = await NativePush.register();
    if (token) {
      console.log('[Native] Push token obtained');
      // TODO: Send token to server for storing
    }

    // Set up app lifecycle listeners
    NativeApp.addStateChangeListener((state) => {
      console.log('[Native] App state changed:', state.isActive ? 'active' : 'background');
    });

    console.log('[Native] Initialization complete');
  } catch (error) {
    console.error('[Native] Initialization error:', error);
  }
}
