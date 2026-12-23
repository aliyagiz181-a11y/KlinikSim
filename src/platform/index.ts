// src/platform/index.ts
import type { PlatformBridge } from './bridge';
import { electronBridge } from './electronBridge';
import { webBridge } from './webBridge';

const isElectronDesktop =
  typeof window !== 'undefined' && Boolean(window.electronAPI);

export const platformBridge: PlatformBridge = isElectronDesktop
  ? electronBridge
  : webBridge;
