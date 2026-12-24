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

  return (
    <div className="bg-gradient-to-r from-sky-900 via-sky-800 to-indigo-900 text-white px-3 py-2 text-xs shadow-md border-b border-sky-700/50 flex items-center justify-between gap-2 z-40 relative shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/30 text-sky-200 font-bold">
          <ArrowDownToLine className="h-3 w-3" />
        </span>
        <span className="font-semibold truncate">
          Yeni sürüm hazır ({updateInfo.version})!
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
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
          className="rounded-md bg-white px-2.5 py-1 font-semibold text-sky-950 transition hover:bg-sky-100 shadow-sm text-xs"
        >
          Güncelle
        </a>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="rounded-md p-1 text-sky-200 hover:bg-sky-800/60 hover:text-white transition"
          aria-label="Kapat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
