// src/components/UpdateBanner.tsx
import { useEffect, useState } from 'react';
import { ArrowDownToLine, X } from 'lucide-react';
import { platformBridge } from '../platform';
import { Capacitor } from '@capacitor/core';

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
}

interface GitHubRelease {
  tag_name: string;
  html_url: string;
  assets: GitHubReleaseAsset[];
}

function parseSemver(v: string): [number, number, number] {
  const clean = v.replace(/^v/i, '').trim();
  const parts = clean.split('.').map((p) => parseInt(p, 10) || 0);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

function isNewerVersion(remoteTag: string, currentVersion: string): boolean {
  const [rMaj, rMin, rPat] = parseSemver(remoteTag);
  const [cMaj, cMin, cPat] = parseSemver(currentVersion);
  if (rMaj > cMaj) return true;
  if (rMaj === cMaj && rMin > cMin) return true;
  if (rMaj === cMaj && rMin === cMin && rPat > cPat) return true;
  return false;
}

export function UpdateBanner() {
  const [updateInfo, setUpdateInfo] = useState<{ version: string; url: string } | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const isDesktop = Boolean(platformBridge.isDesktop);
  const isAndroid = Boolean(platformBridge.isNativeMobile || (typeof Capacitor !== 'undefined' && Capacitor.getPlatform() === 'android'));

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch('https://api.github.com/repos/aliyagiz181-a11y/KlinikSim/releases/latest', {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const release = (await res.json()) as GitHubRelease;
        if (!release || !release.tag_name) return;

        if (!isNewerVersion(release.tag_name, __APP_VERSION__)) return;

        let downloadUrl = release.html_url;
        if (isAndroid) {
          const apkAsset = release.assets?.find((a) => a.name.toLowerCase().endsWith('.apk'));
          if (apkAsset) downloadUrl = apkAsset.browser_download_url;
        } else if (isDesktop) {
          const exeAsset = release.assets?.find((a) => a.name.toLowerCase().endsWith('.exe'));
          if (exeAsset) downloadUrl = exeAsset.browser_download_url;
        }

        if (active) {
          setUpdateInfo({ version: release.tag_name, url: downloadUrl });
        }
      } catch (_e) {
        // fail silently
      }
    })();

    return () => {
      active = false;
    };
  }, [isDesktop, isAndroid]);

  if (!updateInfo || dismissed) return null;

  const latestVersion = updateInfo.version;

  return (
    <div className="w-full shrink-0 min-h-[48px] px-3 py-2.5 bg-sky-600 text-white border-b border-sky-400/40 shadow-sm flex items-center justify-between gap-2.5 relative z-30">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <ArrowDownToLine className="h-4 w-4 shrink-0 text-white" />
        <span className="text-xs sm:text-sm font-medium text-white leading-snug break-words">
          Yeni sürüm hazır (v{latestVersion})
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <a
          href={updateInfo.url}
          onClick={(e) => {
            if (window.electronAPI?.openExternal) {
              e.preventDefault();
              void window.electronAPI.openExternal(updateInfo.url);
            } else {
              e.preventDefault();
              window.open(updateInfo.url, '_blank', 'noopener,noreferrer');
            }
          }}
          target="_blank"
          rel="noopener noreferrer"
          className="px-3 py-1.5 rounded-lg bg-white text-sky-700 font-semibold text-xs whitespace-nowrap shadow-sm transition hover:bg-sky-50"
        >
          Güncelle
        </a>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="p-1.5 text-white/90 hover:text-white transition rounded-md hover:bg-sky-700/50"
          aria-label="Kapat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
