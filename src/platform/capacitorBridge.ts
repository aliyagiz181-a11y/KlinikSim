// src/platform/capacitorBridge.ts
import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import type {
  NotificationCallbacks,
  NotificationPermissionState,
  PickedDocumentFile,
  PlatformBridge,
  ScheduledNotificationPayload,
} from './bridge';
import { pickDocumentFiles } from './webBridge';

const SCHEDULED_TITLE = 'Yeni Hasta Geldi!';
const SCHEDULED_BODY = 'Muayene odasında seni bekleyen yeni bir klinik vaka var.';
const MAX_INT32 = 2_147_483_647;

let permission: NotificationPermissionState = 'default';
let activeCallbacks: NotificationCallbacks | undefined;
let pendingClick: ScheduledNotificationPayload | null = null;
let immediateId = Math.floor(Math.random() * 1_000_000) + 1;
const immediateClicks = new Map<number, () => void>();
/** Planlama ve iptal işlemleri birbirine karışmasın diye sıraya alınır. */
let queue: Promise<void> = Promise.resolve();

function enqueue(job: () => Promise<void>): void {
  queue = queue.then(job).catch((error: unknown) => {
    console.error('Yerel bildirim hatası:', error);
  });
}

function toState(display: string): NotificationPermissionState {
  return display === 'granted' || display === 'denied' ? display : 'default';
}

function toPayload(notification: LocalNotificationSchema): ScheduledNotificationPayload {
  const extra = notification.extra as { timestamp?: number } | undefined;
  return {
    timestamp: extra?.timestamp ?? Date.now(),
    title: notification.title,
    body: notification.body,
  };
}

const isScheduledCase = (n: LocalNotificationSchema): boolean =>
  (n.extra as { kind?: string } | undefined)?.kind === 'case';

// Dinleyiciler uygulama ömrü boyunca yalnızca bir kez bağlanır.
if (Capacitor.isNativePlatform()) {
  void LocalNotifications.checkPermissions().then((s) => {
    permission = toState(s.display);
  });
  void LocalNotifications.addListener('localNotificationReceived', (n) => {
    if (isScheduledCase(n)) activeCallbacks?.onTrigger?.(toPayload(n));
  });
  void LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
    if (isScheduledCase(notification)) {
      const payload = toPayload(notification);
      // Soğuk açılışta geri çağrılar henüz bağlı olmayabilir.
      if (activeCallbacks?.onClick) activeCallbacks.onClick(payload);
      else pendingClick = payload;
      return;
    }
    immediateClicks.get(notification.id)?.();
    immediateClicks.delete(notification.id);
  });
}

async function cancelPending(): Promise<void> {
  const { notifications } = await LocalNotifications.getPending();
  if (notifications.length > 0) {
    await LocalNotifications.cancel({ notifications: notifications.map(({ id }) => ({ id })) });
  }
}

export const capacitorBridge: PlatformBridge = {
  isNativeMobile: true,
  pickDocumentFiles,

  async pickMarkdownFolder(): Promise<PickedDocumentFile[]> {
    const files = await pickDocumentFiles();
    return Promise.all(
      files.map(async (f) => {
        const lower = f.name.toLowerCase();
        const isBinary = lower.endsWith('.pdf') || lower.endsWith('.pptx') || lower.endsWith('.docx');
        const department = 'Genel';
        const relPath = f.webkitRelativePath ? f.webkitRelativePath.replace(/\\/g, '/') : f.name;
        if (isBinary) {
          const buffer = await f.arrayBuffer();
          return {
            fileName: f.name,
            relativePath: relPath,
            department,
            isBinary: true,
            data: new Uint8Array(buffer),
            updatedAt: f.lastModified,
          };
        } else {
          const content = await f.text();
          return {
            fileName: f.name,
            relativePath: relPath,
            department,
            isBinary: false,
            content,
            updatedAt: f.lastModified,
          };
        }
      }),
    );
  },

  getNotificationPermission: () => permission,

  async refreshNotificationPermission() {
    permission = toState((await LocalNotifications.checkPermissions()).display);
    return permission;
  },

  async requestNotificationPermission() {
    permission = toState((await LocalNotifications.requestPermissions()).display);
    return permission;
  },

  sendNotification(title, body, onClick) {
    immediateId = (immediateId % 1_000_000) + 1; // planlı kimliklerden (epoch saniyesi) ayrı aralık
    const id = immediateId;
    if (onClick) immediateClicks.set(id, onClick);
    enqueue(async () => {
      await LocalNotifications.schedule({
        notifications: [
          { id, title, body, schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true } },
        ],
      });
    });
  },

  scheduleNotifications(timestamps, callbacks) {
    activeCallbacks = callbacks;
    if (pendingClick && callbacks?.onClick) {
      callbacks.onClick(pendingClick);
      pendingClick = null;
    }
    enqueue(async () => {
      await cancelPending();
      const now = Date.now();
      const byId = new Map<number, number>();
      for (const ts of timestamps) {
        if (Number.isFinite(ts) && ts > now) byId.set(Math.floor(ts / 1000) % MAX_INT32, ts);
      }
      if (byId.size === 0) return;
      await LocalNotifications.schedule({
        notifications: Array.from(byId, ([id, ts]) => ({
          id,
          title: SCHEDULED_TITLE,
          body: SCHEDULED_BODY,
          schedule: { at: new Date(ts), allowWhileIdle: true },
          extra: { kind: 'case', timestamp: ts },
        })),
      });
    });
  },

  cancelScheduledNotifications() {
    activeCallbacks = undefined;
    enqueue(cancelPending);
  },
};
