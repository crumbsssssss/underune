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
    // Linux matches the first 15 characters of the process name (comm). Native runners have
    // no ".exe"; Windows builds under Proton / Wine keep it ("DELTARUNE.exe"), so try both.
    const names = new Set([imageName, imageName.replace(/\.exe$/i, '')].map((n) => (process.platform === 'linux' ? n.slice(0, 15) : n)));
    const pids = new Set<number>();
    for (const n of names) {
      const out = await run('pgrep', ['-x', n]);
      for (const pid of out.split(/\s+/).filter(Boolean).map(Number)) if (Number.isInteger(pid) && pid !== process.pid) pids.add(pid);
    }
    return [...pids];
  },
  async isSteamRunning() {
    const name = process.platform === 'win32' ? 'steam.exe' : process.platform === 'darwin' ? 'steam_osx' : 'steam';
    return (await this.findByImageName(name)).length > 0;
  },
  async killTree(pid) {
    if (process.platform === 'win32') {
      await run('taskkill.exe', ['/PID', String(pid), '/T', '/F']);
    } else {
      // Games started by Underune lead their own process group (Proton / Wine helpers included).
      try {
        process.kill(-pid, 'SIGTERM');
        return;
      } catch {
        /* not a group leader (e.g. a game Steam started) */
      }
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        /* already gone */
      }
    }
  }
};
/* Made by Crumbs + 21kid */
