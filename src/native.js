// Everything that differs between the website and the iPhone/Android apps lives here.
// On the website these are no-ops, so the site behaves exactly as before.
import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // 'web', 'ios' or 'android'

// The apps carry the web build inside them, so they need the API's full address. The website uses its own origin.
export const API_BASE = isNative ? String(import.meta.env.VITE_API_BASE || '').replace(/\/$/, '') : '';
// The site that hosts the privacy policy, terms and data deletion pages.
export const SITE = API_BASE || '';
export const PUSH_ENABLED = isNative && import.meta.env.VITE_PUSH === '1';

const TOKEN_KEY = 'wl-token';
let token = null;

/** Loads the saved sign-in token before the app first calls the API. */
export async function loadToken() {
  if (!isNative) return;
  const { Preferences } = await import('@capacitor/preferences');
  token = (await Preferences.get({ key: TOKEN_KEY })).value || null;
}
export const authHeaders = () => (isNative && token ? { Authorization: `Bearer ${token}` } : {});
export async function saveToken(value) {
  if (!isNative || !value || value === token) return;
  token = value;
  const { Preferences } = await import('@capacitor/preferences');
  await Preferences.set({ key: TOKEN_KEY, value });
}
export async function clearToken() {
  if (!isNative) return;
  token = null;
  const { Preferences } = await import('@capacitor/preferences');
  await Preferences.remove({ key: TOKEN_KEY });
}

/** Status bar, splash screen and safe areas. */
export async function startNative() {
  if (!isNative) return;
  document.documentElement.classList.add('native', `native-${platform}`);
  // Content runs under the status bar and home indicator; the CSS pads it with the safe-area insets.
  const meta = document.querySelector('meta[name=viewport]');
  if (meta && !meta.content.includes('viewport-fit')) meta.content += ', viewport-fit=cover';
  const { StatusBar, Style } = await import('@capacitor/status-bar');
  StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  if (platform === 'android') StatusBar.setBackgroundColor({ color: '#202020' }).catch(() => {});
}
export async function hideSplash() {
  if (!isNative) return;
  const { SplashScreen } = await import('@capacitor/splash-screen');
  SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => {});
}

/** Opens a web page: in the app's own browser sheet on phones, in a new tab on the website. */
export async function openPage(url) {
  if (!isNative) return window.open(url, '_blank', 'noopener');
  const { Browser } = await import('@capacitor/browser');
  return Browser.open({ url, presentationStyle: 'popover' });
}

export async function copyText(text) {
  if (isNative) {
    const { Clipboard } = await import('@capacitor/clipboard');
    return Clipboard.write({ string: text });
  }
  return navigator.clipboard.writeText(text);
}

export async function haptic() {
  if (!isNative) return;
  const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
  Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
}

/** Android's Back button steps back through the app, and leaves it from the first screen. */
export async function onBackButton() {
  if (platform !== 'android') return () => {};
  const { App } = await import('@capacitor/app');
  const h = await App.addListener('backButton', ({ canGoBack }) => {
    const open = document.querySelector('.overlay');
    if (open) { open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return; }
    if (canGoBack && window.history.state?.inApp) window.history.back();
    else App.minimizeApp();
  });
  return () => h.remove();
}

/** Calls back with true when the app comes to the front and false when it goes to the background. */
export async function onAppState(cb) {
  if (!isNative) return () => {};
  const { App } = await import('@capacitor/app');
  const h = await App.addListener('appStateChange', ({ isActive }) => cb(isActive));
  return () => h.remove();
}

/**
 * Asks for permission to send notifications and registers this phone with the server.
 * Calls onOpen(matchId) when a notification is tapped.
 */
export async function setupPush(register, onOpen) {
  if (!PUSH_ENABLED) return () => {};
  const { PushNotifications } = await import('@capacitor/push-notifications');
  const handles = [
    await PushNotifications.addListener('registration', ({ value }) => register(value).catch(() => {})),
    await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const id = Number(notification.data?.matchId);
      if (id) onOpen(id);
    }),
  ];
  if (platform === 'android') {
    await PushNotifications.createChannel({ id: 'messages', name: 'Messages', description: 'New messages from your matches', importance: 4 }).catch(() => {});
  }
  let status = await PushNotifications.checkPermissions();
  if (status.receive === 'prompt' || status.receive === 'prompt-with-rationale') status = await PushNotifications.requestPermissions();
  if (status.receive === 'granted') await PushNotifications.register();
  return () => handles.forEach((h) => h.remove());
}
export async function clearBadge() {
  if (!PUSH_ENABLED) return;
  const { PushNotifications } = await import('@capacitor/push-notifications');
  PushNotifications.removeAllDeliveredNotifications().catch(() => {});
}
