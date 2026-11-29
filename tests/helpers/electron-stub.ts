/**
 * Minimal stand-in for the "electron" module so main-process services can be
 * unit-tested in plain Node.js. Services are written to receive Electron
 * features through small injected interfaces, so very little is needed here.
 */
export const app = {
  getPath: () => process.cwd(),
  getVersion: () => '0.0.0-test',
  isPackaged: false
};
export const shell = {
  openPath: async () => '',
  openExternal: async () => undefined,
  showItemInFolder: () => undefined
};
export const safeStorage = {
  isEncryptionAvailable: () => false,
  encryptString: (s: string) => Buffer.from(s, 'utf8'),
  decryptString: (b: Buffer) => b.toString('utf8')
};
export default { app, shell, safeStorage };
/* Made by Crumbs + 21kid */
