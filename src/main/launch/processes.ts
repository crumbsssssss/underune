/**
 * Operating-system process helpers, wrapped in an interface so the launcher
 * can be unit-tested with a fake implementation.
 *
 * Windows uses the built-in tasklist.exe / taskkill.exe tools (no native
 * modules, no PowerShell start-up cost). Other platforms use pgrep/kill.
 */
import { execFile } from 'node:child_process';

export interface ProcessProbe {
  /** PIDs of processes with this executable name (e.g. "UNDERTALE.exe"). */
  findByImageName(imageName: string): Promise<number[]>;
  isSteamRunning(): Promise<boolean>;
  /** Terminates a process and its children. */
  killTree(pid: number): Promise<void>;
}

const run = (file: string, args: string[]): Promise<string> =>
  new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 10_000 }, (err, stdout) => resolve(err ? '' : stdout));
  });

export const systemProcessProbe: ProcessProbe = {
  async findByImageName(imageName) {
    if (process.platform === 'win32') {
      const out = await run('tasklist.exe', ['/FI', `IMAGENAME eq ${imageName}`, '/FO', 'CSV', '/NH']);
      return out
        .split(/\r?\n/)
        .map((line) => line.match(/^"([^"]+)","(\d+)"/))
        .filter((m): m is RegExpMatchArray => !!m && m[1].toLowerCase() === imageName.toLowerCase())
        .map((m) => Number(m[2]));
    }
    const out = await run('pgrep', ['-x', imageName.replace(/\.exe$/i, '')]);
    return out.split(/\s+/).filter(Boolean).map(Number);
  },
  async isSteamRunning() {
    const name = process.platform === 'win32' ? 'steam.exe' : process.platform === 'darwin' ? 'steam_osx' : 'steam';
    return (await this.findByImageName(name)).length > 0;
  },
  async killTree(pid) {
    if (process.platform === 'win32') {
      await run('taskkill.exe', ['/PID', String(pid), '/T', '/F']);
    } else {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        /* already gone */
      }
    }
  }
};
/* Made by Crumbs + 21kid */
