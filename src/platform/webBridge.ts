// src/platform/webBridge.ts
import type {
  NotificationCallbacks,
  NotificationPermissionState,
  PickedDocumentFile,
  PlatformBridge,
  ScheduledNotificationPayload,
} from './bridge';

interface FileSystemFileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
}

interface FileSystemDirectoryHandleLike {
  readonly kind: 'directory';
  readonly name: string;
  values(): AsyncIterableIterator<FileSystemFileHandleLike | FileSystemDirectoryHandleLike>;
}

interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandleLike>;
}

const POLL_INTERVAL_MS = 30_000;
const STALE_THRESHOLD_MS = 15 * 60 * 1000;

let pollTimerId: number | null = null;
let pendingTimestamps: number[] = [];
let activeCallbacks: NotificationCallbacks | undefined;

const isSupportedDocument = (name: string): boolean => {
  const lower = name.toLowerCase();
  return ['.md', '.txt', '.pdf', '.docx', '.pptx'].some((ext) => lower.endsWith(ext));
};

const isHiddenSegment = (segment: string): boolean => segment.startsWith('.') || segment.startsWith('~$');

async function collectFromDirectoryHandle(
  dirHandle: FileSystemDirectoryHandleLike,
  prefix = '',
  rootName = dirHandle.name,
): Promise<PickedDocumentFile[]> {
  const results: PickedDocumentFile[] = [];

  for await (const entry of dirHandle.values()) {
    if (isHiddenSegment(entry.name)) continue;

    const currentPath = prefix ? `${prefix}/${entry.name}` : entry.name;

    if (entry.kind === 'directory') {
      const nested = await collectFromDirectoryHandle(entry, currentPath, rootName);
      results.push(...nested);
    } else if (entry.kind === 'file' && isSupportedDocument(entry.name)) {
      const file = await entry.getFile();
      const parts = currentPath.split('/').filter(Boolean);
      const department = parts.length > 1 ? parts[0] : (rootName || 'Genel');
      const lower = entry.name.toLowerCase();
      const isBinary = lower.endsWith('.pdf') || lower.endsWith('.pptx') || lower.endsWith('.docx');

      if (isBinary) {
        const buffer = await file.arrayBuffer();
        results.push({
          fileName: entry.name,
          relativePath: currentPath,
          department,
          isBinary: true,
          data: new Uint8Array(buffer),
          updatedAt: file.lastModified,
        });
      } else {
        const content = await file.text();
        results.push({
          fileName: entry.name,
          relativePath: currentPath,
          department,
          isBinary: false,
          content,
          updatedAt: file.lastModified,
        });
      }
    }
  }

  return results;
}

function stripRootFolder(webkitRelativePath: string, fallbackName: string): string {
  const normalized = webkitRelativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return fallbackName;
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? fallbackName;
  return parts.slice(1).join('/');
}

function pickViaHiddenInput(): Promise<PickedDocumentFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = DOCUMENT_ACCEPT;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '-9999px';
    input.style.opacity = '0';

    let settled = false;

    const cleanup = (): void => {
      window.removeEventListener('focus', handleWindowFocus);
      if (input.parentNode) input.parentNode.removeChild(input);
    };

    const finish = (files: PickedDocumentFile[]): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(files);
    };

    const handleChange = async (): Promise<void> => {
      const fileList = input.files;
      if (!fileList || fileList.length === 0) {
        finish([]);
        return;
      }

      const picked: PickedDocumentFile[] = [];
      for (const file of Array.from(fileList)) {
        if (!isSupportedDocument(file.name)) continue;
        const relPath = stripRootFolder(file.webkitRelativePath, file.name);
        const parts = relPath.split('/').filter(Boolean);
        if (parts.some(isHiddenSegment)) continue;
        const department = parts.length > 1 ? parts[0] : 'Genel';
        const lower = file.name.toLowerCase();
        const isBinary = lower.endsWith('.pdf') || lower.endsWith('.pptx') || lower.endsWith('.docx');

        if (isBinary) {
          const buffer = await file.arrayBuffer();
          picked.push({
            fileName: file.name,
            relativePath: relPath,
            department,
            isBinary: true,
            data: new Uint8Array(buffer),
            updatedAt: file.lastModified,
          });
        } else {
          const content = await file.text();
          picked.push({
            fileName: file.name,
            relativePath: relPath,
            department,
            isBinary: false,
            content,
            updatedAt: file.lastModified,
          });
        }
      }

      finish(picked);
    };

    const handleCancel = (): void => {
      finish([]);
    };

    const handleWindowFocus = (): void => {
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish([]);
        }
      }, 400);
    };

    input.addEventListener('change', () => {
      void handleChange();
    });
    input.addEventListener('cancel', handleCancel);
    window.addEventListener('focus', handleWindowFocus);

    document.body.appendChild(input);
    input.click();
  });
}

async function pickMarkdownFolder(): Promise<PickedDocumentFile[]> {
  const win = window as WindowWithDirectoryPicker;

  if (typeof win.showDirectoryPicker === 'function') {
    try {
      const dirHandle = await win.showDirectoryPicker({ mode: 'read' });
      return await collectFromDirectoryHandle(dirHandle);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return [];
      }
      // Bazı tarayıcı/iframe kısıtlamalarında klasik klasör seçiciye düş.
      return pickViaHiddenInput();
    }
  }

  return pickViaHiddenInput();
}

// MIME türleri, uzantı filtresini tanımayan Android WebView'ler için eklenir.
const DOCUMENT_ACCEPT = [
  '.md,.txt,.pdf,.docx,.pptx',
  'text/markdown,text/plain,application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
].join(',');

export function pickDocumentFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = DOCUMENT_ACCEPT;
    input.style.display = 'none';

    const finish = (files: File[]): void => {
      input.remove();
      resolve(files);
    };
    // Odak olayına güvenilmez: Android'de büyük dosyalar 'change'i geciktirebilir.
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => finish([]));

    document.body.appendChild(input);
    input.click();
  });
}

function getNotificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  const permission = await Notification.requestPermission();
  return permission;
}

function sendNotification(title: string, body: string, onClick?: () => void): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  const notification = new Notification(title, { body });
  notification.onclick = () => {
    window.focus();
    onClick?.();
    notification.close();
  };
}

function cancelScheduledNotifications(): void {
  if (pollTimerId !== null && typeof window !== 'undefined') {
    window.clearInterval(pollTimerId);
  }
  pollTimerId = null;
  pendingTimestamps = [];
  activeCallbacks = undefined;
}

function checkDueNotifications(): void {
  if (pendingTimestamps.length === 0) {
    cancelScheduledNotifications();
    return;
  }

  const now = Date.now();
  const due: number[] = [];
  const upcoming: number[] = [];

  for (const ts of pendingTimestamps) {
    if (ts <= now) {
      // Çok eski (kapalı sekmeden kalma) kayıtları sessizce düşür.
      if (now - ts <= STALE_THRESHOLD_MS) {
        due.push(ts);
      }
    } else {
      upcoming.push(ts);
    }
  }

  pendingTimestamps = upcoming;

  for (const ts of due) {
    const payload: ScheduledNotificationPayload = {
      timestamp: ts,
      title: 'Yeni Hasta Geldi!',
      body: 'Muayene odasında seni bekleyen yeni bir klinik vaka var.',
    };
    activeCallbacks?.onTrigger?.(payload);
    sendNotification(payload.title, payload.body, () => {
      activeCallbacks?.onClick?.(payload);
    });
  }

  if (pendingTimestamps.length === 0) {
    cancelScheduledNotifications();
  }
}

function scheduleNotifications(
  timestamps: number[],
  callbacks?: NotificationCallbacks,
): void {
  cancelScheduledNotifications();
  if (typeof window === 'undefined') return;

  const now = Date.now();
  const uniqueFuture = Array.from(
    new Set(timestamps.filter((ts) => Number.isFinite(ts) && ts > now - STALE_THRESHOLD_MS)),
  ).sort((a, b) => a - b);

  if (uniqueFuture.length === 0) return;

  pendingTimestamps = uniqueFuture;
  activeCallbacks = callbacks;
  pollTimerId = window.setInterval(checkDueNotifications, POLL_INTERVAL_MS);
}

const isIOSWeb =
  typeof window !== 'undefined' &&
  (/iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

const isStandalonePWA =
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true);

export const webBridge: PlatformBridge = {
  isIOSWeb,
  isStandalonePWA,
  pickMarkdownFolder,
  pickDocumentFiles,
  getNotificationPermission,
  requestNotificationPermission,
  sendNotification,
  scheduleNotifications,
  cancelScheduledNotifications,
};
