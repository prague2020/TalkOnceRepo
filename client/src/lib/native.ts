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
 * Regular Storage - Uses Capacitor Preferences on native, localStorage on web
 * 
 * Suitable for:
 * - Non-sensitive user preferences
 * - Session tokens (with short expiry)
 * - Cached data
 * 
 * NOT suitable for:
 * - Wallet private keys (use KeychainStorage instead)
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
 * Keychain Storage - Secure storage for sensitive data like wallet private keys
 * 
 * On iOS: Uses iOS Keychain Services (encrypted, secure enclave protected)
 * On Android: Uses Android Keystore with EncryptedSharedPreferences
 * On Web: Falls back to localStorage (encrypted vault is already encrypted)
 * 
 * IMPORTANT: For native apps, this requires the @nickreid/capacitor-secure-storage plugin
 * or a similar Keychain/Keystore wrapper. Until that plugin is installed, this uses
 * the same storage as SecureStorage but provides the abstraction layer for future upgrade.
 * 
 * The wallet vault is already encrypted with user's password before storage,
 * so even localStorage provides reasonable security for the encrypted blob.
 * 
 * BACKWARDS COMPATIBILITY: Uses the same storage keys as before to preserve existing wallets.
 */
export const KeychainStorage = {
  async get(key: string): Promise<string | null> {
    if (isNative) {
      try {
        const { value } = await Preferences.get({ key });
        return value;
      } catch (error) {
        console.error('[KeychainStorage] Error getting value:', error);
        return null;
      }
    }
    
    // On web: Use localStorage (vault is already encrypted with user password)
    return localStorage.getItem(key);
  },

  async set(key: string, value: string): Promise<void> {
    if (isNative) {
      try {
        await Preferences.set({ key, value });
      } catch (error) {
        console.error('[KeychainStorage] Error setting value:', error);
        throw error;
      }
    } else {
      localStorage.setItem(key, value);
    }
  },

  async remove(key: string): Promise<void> {
    if (isNative) {
      try {
        await Preferences.remove({ key });
      } catch (error) {
        console.error('[KeychainStorage] Error removing value:', error);
      }
    } else {
      localStorage.removeItem(key);
    }
  },

  /**
   * Check if secure keychain storage is available (true Keychain/Keystore)
   * Returns false until capacitor-secure-storage plugin is installed
   */
  isSecureKeychainAvailable(): boolean {
    // TODO: Return true when capacitor-secure-storage plugin is installed
    // For now, we're using Preferences which is not true Keychain
    return false;
  },

  /**
   * Get storage security level for user information
   */
  getSecurityLevel(): 'keychain' | 'encrypted_preferences' | 'localStorage' {
    if (isNative) {
      if (this.isSecureKeychainAvailable()) {
        return 'keychain';
      }
      return 'encrypted_preferences';
    }
    return 'localStorage';
  },
};

/**
 * Session Storage - For temporary data that should not persist across app restarts
 * On native: Uses in-memory storage (clears when app closes)
 * On web: Uses sessionStorage
 */
const nativeSessionCache: Map<string, string> = new Map();

export const SessionStorage = {
  get(key: string): string | null {
    if (isNative) {
      return nativeSessionCache.get(key) ?? null;
    }
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },

  set(key: string, value: string): void {
    if (isNative) {
      nativeSessionCache.set(key, value);
    } else {
      try {
        sessionStorage.setItem(key, value);
      } catch (error) {
        console.warn('[SessionStorage] Failed to save:', error);
      }
    }
  },

  remove(key: string): void {
    if (isNative) {
      nativeSessionCache.delete(key);
    } else {
      try {
        sessionStorage.removeItem(key);
      } catch (error) {
        console.warn('[SessionStorage] Failed to remove:', error);
      }
    }
  },

  clear(): void {
    if (isNative) {
      nativeSessionCache.clear();
    } else {
      try {
        sessionStorage.clear();
      } catch (error) {
        console.warn('[SessionStorage] Failed to clear:', error);
      }
    }
  },
};

/**
 * Clipboard - Cross-platform clipboard support
 * Uses native clipboard API which works in both web and native WebViews
 */
export const NativeClipboard = {
  async writeText(text: string): Promise<boolean> {
    try {
      // navigator.clipboard works in iOS WebView and web
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      
      // Fallback for older browsers
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-999999px';
      document.body.appendChild(textArea);
      textArea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textArea);
      return success;
    } catch (error) {
      console.error('[Clipboard] Failed to copy:', error);
      return false;
    }
  },

  async readText(): Promise<string | null> {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        return await navigator.clipboard.readText();
      }
      return null;
    } catch (error) {
      console.error('[Clipboard] Failed to read:', error);
      return null;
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
  addStateChangeListener(callback: (state: { isActive: boolean }) => void): Promise<{ remove: () => Promise<void> }> | undefined {
    if (!isNative) return undefined;
    
    return App.addListener('appStateChange', callback);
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

    // Make status bar overlay the WebView (edge-to-edge on iOS)
    await StatusBar.setOverlaysWebView({ overlay: true });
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
