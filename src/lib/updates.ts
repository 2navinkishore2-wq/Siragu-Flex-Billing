import { APP_VERSION } from './defaults';
import { bridge, openExternal, type UpdateStatus } from './platform';

export const GITHUB_REPO =
  ((import.meta.env as Record<string, string | undefined>).VITE_GITHUB_REPO || '').trim() ||
  'your-account/siragu-flex-billing';

export function compareVersions(a: string, b: string): number {
  const norm = (value: string) =>
    value
      .replace(/^v/i, '')
      .split(/[.+-]/)
      .map((part) => Number.parseInt(part, 10) || 0);
  const left = norm(a);
  const right = norm(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export interface ReleaseCheck {
  ok: boolean;
  available: boolean;
  currentVersion: string;
  latestVersion?: string;
  notes?: string;
  releaseUrl?: string;
  apkUrl?: string;
  apkName?: string;
  message: string;
}

export function isGitHubRepoConfigured(): boolean {
  return /^[\w.-]+\/[\w.-]+$/.test(GITHUB_REPO) && !/your-account/i.test(GITHUB_REPO);
}

/** Ask GitHub for the newest published release of this repository. */
export async function checkGitHubRelease(currentVersion = APP_VERSION): Promise<ReleaseCheck> {
  if (!isGitHubRepoConfigured()) {
    return {
      ok: false,
      available: false,
      currentVersion,
      message: 'Update repository is not configured. Set VITE_GITHUB_REPO and rebuild.',
    };
  }
  try {
    const response = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (response.status === 404) {
      return {
        ok: false,
        available: false,
        currentVersion,
        message: 'No published release was found for this repository yet.',
      };
    }
    if (!response.ok) {
      return {
        ok: false,
        available: false,
        currentVersion,
        message: `GitHub returned ${response.status}. Try again later.`,
      };
    }
    const release = (await response.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      assets?: { name: string; browser_download_url: string; size: number }[];
    };
    const latestVersion = (release.tag_name || release.name || '').replace(/^v/i, '') || currentVersion;
    const apk = release.assets?.find((asset) => /\.apk$/i.test(asset.name));
    const comparison = compareVersions(latestVersion, currentVersion);
    return {
      ok: true,
      available: comparison > 0,
      currentVersion,
      latestVersion,
      notes: (release.body || '').slice(0, 4000),
      releaseUrl: release.html_url,
      apkUrl: apk?.browser_download_url,
      apkName: apk?.name,
      message: comparison > 0 ? `Version ${latestVersion} is available.` : 'You are on the latest version.',
    };
  } catch (error) {
    return {
      ok: false,
      available: false,
      currentVersion,
      message: `Could not reach GitHub: ${(error as Error).message || 'network error'}.`,
    };
  }
}

export interface DesktopUpdate {
  supported: boolean;
  check: () => Promise<void>;
  download: () => Promise<void>;
  install: () => Promise<void>;
  onStatus: (callback: (status: UpdateStatus) => void) => () => void;
}

export function desktopUpdater(): DesktopUpdate | null {
  const api = bridge()?.updater;
  if (!api) return null;
  return {
    supported: true,
    check: async () => {
      await api.check();
    },
    download: async () => {
      await api.download();
    },
    install: async () => {
      await api.install();
    },
    onStatus: api.onStatus,
  };
}

export async function openReleasePage(url?: string): Promise<void> {
  await openExternal(url || `https://github.com/${GITHUB_REPO}/releases/latest`);
}
