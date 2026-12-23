// src/platform/bridge.ts

export interface PickedMarkdownFile {
  fileName: string;
  /** Seçilen kök klasör adı hariç göreli yol (ör. Kardiyoloji/Aritmiler.md). */
  relativePath: string;
  content: string;
  updatedAt?: number;
}

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface ScheduledNotificationPayload {
  timestamp: number;
  title: string;
  body: string;
}

export interface NotificationCallbacks {
  /** Bildirim zamanı geldiğinde her durumda (izin yoksa bile banner için) tetiklenir. */
  onTrigger?: (payload: ScheduledNotificationPayload) => void;
  /** Sistem bildirimi tıklandığında tetiklenir. */
  onClick?: (payload: ScheduledNotificationPayload) => void;
}

export interface PlatformBridge {
  pickMarkdownFolder(): Promise<PickedMarkdownFile[]>;
  getNotificationPermission(): NotificationPermissionState;
  requestNotificationPermission(): Promise<NotificationPermissionState>;
  sendNotification(title: string, body: string, onClick?: () => void): void;
  scheduleNotifications(timestamps: number[], callbacks?: NotificationCallbacks): void;
  cancelScheduledNotifications(): void;
}
