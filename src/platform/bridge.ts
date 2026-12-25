// src/platform/bridge.ts

export interface PickedDocumentFile {
  fileName: string;
  relativePath: string;
  department: string;
  isBinary: boolean;
  content?: string;
  data?: Uint8Array;
  updatedAt?: number;
}

export type PickedMarkdownFile = PickedDocumentFile;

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
  isDesktop?: boolean;
  isNativeMobile?: boolean;
  isIOSWeb?: boolean;
  isStandalonePWA?: boolean;
  /** Tekli/çoklu ders dosyası seçimi; tüm platformlarda bulunur. */
  pickDocumentFiles?(): Promise<File[]>;
  /** İzni sormadan güncel durumu okur (yalnızca yerel mobil). */
  refreshNotificationPermission?(): Promise<NotificationPermissionState>;
  pickMarkdownFolder(): Promise<PickedMarkdownFile[]>;
  getNotificationPermission(): NotificationPermissionState;
  requestNotificationPermission(): Promise<NotificationPermissionState>;
  sendNotification(title: string, body: string, onClick?: () => void): void;
  scheduleNotifications(timestamps: number[], callbacks?: NotificationCallbacks): void;
  cancelScheduledNotifications(): void;
  getAutoLaunch?(): Promise<boolean>;
  setAutoLaunch?(enabled: boolean): Promise<void>;
}

export interface ElectronSendNotificationPayload {
  title: string;
  body: string;
  id: string;
}

export interface ElectronAPI {
  pickMarkdownFolder(): Promise<PickedMarkdownFile[]>;
  scheduleNotifications(timestamps: number[]): Promise<void>;
  cancelNotifications(): Promise<void>;
  sendNotification(payload: ElectronSendNotificationPayload): Promise<void>;
  getAutoLaunch(): Promise<boolean>;
  setAutoLaunch(enabled: boolean): Promise<boolean>;
  openExternal(url: string): Promise<void>;
  saveJson(defaultPath: string, data: string): Promise<{ filePath?: string; canceled?: boolean }>;
  onNotificationTrigger(
    callback: (payload: ScheduledNotificationPayload) => void,
  ): () => void;
  onNotificationClick(
    callback: (payload: ScheduledNotificationPayload) => void,
  ): () => void;
  onImmediateNotificationClick(callback: (id: string) => void): () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
