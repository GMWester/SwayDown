// The programs that come with SwayDown: where they are, how to run them, and how to make
// sure nothing keeps running after they are told to stop.

import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';

export interface ToolPaths {
  /** Writes the .mkv files. */
  media: string;
  /** Finds and fetches videos. */
  downloader: string;
  /** SwayDown itself, which lends the downloader its JavaScript engine. */
  engine: string;
}

export interface ToolPlaces {
  platform: NodeJS.Platform;
  arch: string;
  resources: string;
  /** The project's folder when running from source, otherwise null. */
  project: string | null;
  engine: string;
}

export function toolPaths({ platform, arch, resources, project, engine }: ToolPlaces): ToolPaths {
  const system = platform === 'win32' ? 'win' : platform === 'darwin' ? 'mac' : 'linux';
  const place = (tool: string) =>
    project ? join(project, 'build', tool, `${system}-${arch}`) : join(resources, tool);
  return {
    media: join(place('media'), system === 'win' ? 'ffmpeg.exe' : 'ffmpeg'),
    downloader: join(place('downloader'), downloaderName(platform, arch)),
    engine,
  };
}

export function downloaderName(platform: NodeJS.Platform, arch: string): string {
  if (platform === 'win32') return arch === 'arm64' ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe';
  if (platform === 'darwin') return 'yt-dlp_macos';
  return arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

/** What the downloader's releases call the ready-to-run folder for a system. */
export function downloaderArchive(platform: NodeJS.Platform, arch: string): string {
  if (platform === 'win32') return arch === 'arm64' ? 'yt-dlp_win_arm64.zip' : 'yt-dlp_win.zip';
  if (platform === 'darwin') return 'yt-dlp_macos.zip';
  return arch === 'arm64' ? 'yt-dlp_linux_aarch64.zip' : 'yt-dlp_linux.zip';
}

export interface Finished {
  /** Null when it was stopped or never started. */
  code: number | null;
  out: string;
  err: string;
  stopped: boolean;
}

export interface Running {
  done: Promise<Finished>;
  /** Ends it and everything it started. */
  stop(): Promise<void>;
}

export interface ToolOptions {
  env?: Record<string, string>;
  cwd?: string;
  /** Called with every line printed. The lines are then not collected in `out`. */
  onLine?: (line: string) => void;
}

const COMPLAINT_LIMIT = 64_000;
const PATIENCE = 2000;

export function startTool(command: string, args: readonly string[], options: ToolOptions = {}): Running {
  const unix = process.platform !== 'win32';
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    // Its own group, so that stopping it reaches the programs it started.
    detached: unix,
  });

  let out = '';
  let err = '';
  let stopped = false;
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    out += text;
    if (!options.onLine) return;
    const lines = out.split(/\r?\n/);
    out = lines.pop() ?? '';
    for (const line of lines) options.onLine(line);
  });
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    err = (err + text).slice(-COMPLAINT_LIMIT);
  });

  const done = new Promise<Finished>((finish) => {
    child.on('error', (error) => finish({ code: null, out, err: `${err}${error.message}`, stopped }));
    child.on('close', (code) => {
      if (options.onLine && out) options.onLine(out);
      finish({ code: stopped ? null : code, out: options.onLine ? '' : out, err, stopped });
    });
  });

  const signal = (name: NodeJS.Signals) => {
    if (child.pid === undefined) return;
    try {
      if (unix) process.kill(-child.pid, name);
      else spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    } catch {
      // It ended by itself in the meantime.
    }
  };

  return {
    done,
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      stopped = true;
      // Like Ctrl+C: the downloader then saves what it has, so it can go on from there later.
      signal('SIGINT');
      const patience = setTimeout(() => signal('SIGKILL'), PATIENCE);
      await done;
      clearTimeout(patience);
    },
  };
}

export function runTool(command: string, args: readonly string[], options: Omit<ToolOptions, 'onLine'> = {}): Promise<Finished> {
  return startTool(command, args, options).done;
}
