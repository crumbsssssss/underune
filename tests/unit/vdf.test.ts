import { describe, expect, it } from 'vitest';
import { parseVdf, vdfObject, vdfString, VdfParseError } from '../../src/main/steam/vdf';
import { parseAppManifest, parseLibraryFolders } from '../../src/main/steam/libraryScanner';

// Same shape as a real appmanifest (the owner id is a made-up placeholder).
const MANIFEST = `"AppState"
{
	"appid"		"1671210"
	"Universe"		"1"
	"LauncherPath"		"C:\\\\Program Files (x86)\\\\Steam\\\\steam.exe"
	"name"		"DELTARUNE"
	"StateFlags"		"4"
	"installdir"		"DELTARUNE"
	"LastUpdated"		"1794310449"
	"SizeOnDisk"		"889832676"
	"buildid"		"24484059"
	"LastOwner"		"00000000000000000"
	"InstalledDepots"
	{
		"1671212"
		{
			"manifest"		"2054633419585385858"
			"size"		"889832676"
		}
	}
	"UserConfig" { "language" "english" }
}`;

describe('VDF parser', () => {
  it('parses nested blocks, escapes and case-insensitive lookups', () => {
    const doc = parseVdf(MANIFEST);
    const state = vdfObject(doc, 'appstate');
    expect(vdfString(state, 'INSTALLDIR')).toBe('DELTARUNE');
    expect(vdfString(state, 'LauncherPath')).toBe('C:\\Program Files (x86)\\Steam\\steam.exe');
    expect(vdfObject(vdfObject(state, 'InstalledDepots'), '1671212')).toEqual({ manifest: '2054633419585385858', size: '889832676' });
  });

  it('ignores comments, BOM, unquoted tokens and platform conditions', () => {
    const doc = parseVdf('\uFEFF// header comment\nroot { key value [$WIN32] "q" "x y" // trailing\n }');
    expect(doc).toEqual({ root: { key: 'value', q: 'x y' } });
  });

  it('reports malformed files with a position', () => {
    expect(() => parseVdf('"a" { "b" "c"')).toThrow(VdfParseError);
    expect(() => parseVdf('"a" "unterminated')).toThrow(/Unterminated string/);
    expect(() => parseVdf('}')).toThrow(/Unexpected closing brace/);
  });

  it('turns an app manifest into the game folder path and build id', () => {
    const m = parseAppManifest(parseVdf(MANIFEST), 'D:\\Lib\\steamapps\\appmanifest_1671210.acf', 'D:\\Lib');
    expect(m).not.toBeNull();
    expect(m!.appId).toBe(1671210);
    expect(m!.buildId).toBe('24484059');
    expect(m!.fullyInstalled).toBe(true);
    expect(m!.gamePath.replace(/\\/g, '/')).toBe('D:/Lib/steamapps/common/DELTARUNE');
    expect(m!.lastUpdated).toBe(new Date(1794310449 * 1000).toISOString());
  });

  it('flags manifests whose StateFlags lack "fully installed"', () => {
    const m = parseAppManifest(parseVdf(MANIFEST.replace('"StateFlags"\t\t"4"', '"StateFlags"\t\t"1026"')), 'x', 'D:\\Lib');
    expect(m!.fullyInstalled).toBe(false);
  });

  it('reads both libraryfolders.vdf formats', () => {
    const modern = parseLibraryFolders(
      parseVdf('"libraryfolders" { "0" { "path" "C:\\\\Steam" "label" "" "apps" { "391540" "1" } } "1" { "path" "E:\\\\Games" "label" "Big drive" "apps" { "1671210" "2" } } }')
    );
    expect(modern).toEqual([
      { path: 'C:\\Steam', label: '', appIds: [391540] },
      { path: 'E:\\Games', label: 'Big drive', appIds: [1671210] }
    ]);
    const legacy = parseLibraryFolders(parseVdf('"LibraryFolders" { "TimeNextStatsReport" "1" "ContentStatsID" "2" "1" "D:\\\\SteamLibrary" }'));
    expect(legacy).toEqual([{ path: 'D:\\SteamLibrary', label: '', appIds: [] }]);
  });
});
/* Made by Crumbs + 21kid */
