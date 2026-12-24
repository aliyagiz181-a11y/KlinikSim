// src/platform/electronBridge.ts
import type {
  ElectronAPI,
  NotificationCallbacks,
  NotificationPermissionState,
  PickedMarkdownFile,
  PlatformBridge,
} from './bridge';
import { pickDocumentFiles } from './webBridge';

let unsubscribeTrigger: (() => void) | null = null;
let unsubscribeClick: (() => void) | null = null;
let unsubscribeImmediateClick: (() => void) | null = null;

const immediateClickHandlers = new Map<string, () => void>();
const MAX_PENDING_IMMEDIATE_HANDLERS = 50;

function getElectronAPI(): ElectronAPI | null {
  if (typeof window === 'undefined' || !window.electronAPI) {
    return null;
  }
  return window.electronAPI;
}

function cleanupScheduledListeners(): void {
  if (unsubscribeTrigger) {
    unsubscribeTrigger();
    unsubscribeTrigger = null;
  }
  if (unsubscribeClick) {
    unsubscribeClick();
    unsubscribeClick = null;
  }
}

function ensureImmediateClickListener(api: ElectronAPI): void {
  if (unsubscribeImmediateClick) return;
  unsubscribeImmediateClick = api.onImmediateNotificationClick((id) => {
    const handler = immediateClickHandlers.get(id);
    if (!handler) return;
    immediateClickHandlers.delete(id);
    handler();
  });
}

function generateNotificationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `notif-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function pickMarkdownFolder(): Promise<PickedMarkdownFile[]> {
  const api = getElectronAPI();
  if (!api) return [];
  return api.pickMarkdownFolder();
}

function getNotificationPermission(): NotificationPermissionState {
  return 'granted';
}

function requestNotificationPermission(): Promise<NotificationPermissionState> {
  return Promise.resolve('granted');
}

function sendNotification(title: string, body: string, onClick?: () => void): void {
  const api = getElectronAPI();
  if (!api) return;

  const id = generateNotificationId();

  if (onClick) {
    ensureImmediateClickListener(api);

    if (immediateClickHandlers.size >= MAX_PENDING_IMMEDIATE_HANDLERS) {
      const oldestKey = immediateClickHandlers.keys().next().value;
      if (oldestKey !== undefined) {
        immediateClickHandlers.delete(oldestKey);
      }
    }

    immediateClickHandlers.set(id, onClick);
  }

  void api.sendNotification({ title, body, id });
}

function scheduleNotifications(
  timestamps: number[],
  callbacks?: NotificationCallbacks,
): void {
  const api = getElectronAPI();
  cleanupScheduledListeners();
  if (!api) return;

  if (callbacks?.onTrigger) {
    const onTrigger = callbacks.onTrigger;
    unsubscribeTrigger = api.onNotificationTrigger((payload) => {
      onTrigger(payload);
    });
  }

  if (callbacks?.onClick) {
    const onClick = callbacks.onClick;
    unsubscribeClick = api.onNotificationClick((payload) => {
      onClick(payload);
    });
  }

  void api.scheduleNotifications(timestamps);
}

function cancelScheduledNotifications(): void {
  cleanupScheduledListeners();
  const api = getElectronAPI();
  if (!api) return;
  void api.cancelNotifications();
}

async function getAutoLaunch(): Promise<boolean> {
  const api = getElectronAPI();
  if (!api) return false;
  return api.getAutoLaunch();
}

async function setAutoLaunch(enabled: boolean): Promise<void> {
  const api = getElectronAPI();
  if (!api) return;
  await api.setAutoLaunch(enabled);
}

export const electronBridge: PlatformBridge = {
  isDesktop: true,
  pickMarkdownFolder,
  pickDocumentFiles,
  getNotificationPermission,
  requestNotificationPermission,
  sendNotification,
  scheduleNotifications,
  cancelScheduledNotifications,
  getAutoLaunch,
  setAutoLaunch,
};
