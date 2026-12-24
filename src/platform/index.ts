// src/platform/index.ts
import { Capacitor } from '@capacitor/core';
import type { PlatformBridge } from './bridge';
import { capacitorBridge } from './capacitorBridge';
import { electronBridge } from './electronBridge';
import { webBridge } from './webBridge';

const isElectronDesktop =
  typeof window !== 'undefined' && Boolean(window.electronAPI);

export const platformBridge: PlatformBridge = isElectronDesktop
  ? electronBridge
  : Capacitor.isNativePlatform()
    ? capacitorBridge
    : webBridge;
