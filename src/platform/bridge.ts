// src/platform/bridge.ts

export interface PickedMarkdownFile {
  fileName: string;
  /** Seçilen kök klasör adı hariç göreli yol (ör. Kardiyoloji/Aritmiler.md). */
  relativePath: string;
  content: string;
  updatedAt?: number;
}

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface PlatformBridge {
  pickMarkdownFolder(): Promise<PickedMarkdownFile[]>;
  requestNotificationPermission(): Promise<NotificationPermissionState>;
  sendNotification(title: string, body: string): void;
}
