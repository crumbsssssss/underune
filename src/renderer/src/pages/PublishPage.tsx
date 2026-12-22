/**
 * Publish: a guided wizard for mods, modpack publishing from an instance,
 * "My listings" management and the "Create patch" tool for creators.
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Boxes, CircleCheck, FileUp, GitCompare, Image, Package, Pencil, Send, Upload, XCircle } from 'lucide-react';
import { GAMES, dataLocation, type GameId } from '@shared/games';
import { formatBytes, formatDate, formatRelative } from '@shared/format';
import type { MyListing, PatchCreationResult, PublishModInput, ValidationReport } from '@shared/types';
import { api, errorText } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, EmptyState, Field, Modal, Notice, Segmented, Spinner } from '../components/ui';

type Tab = 'mod' | 'modpack' | 'listings' | 'patch';
const CATEGORIES = ['Gameplay', 'Graphics', 'UI', 'Characters', 'Music', 'Sound', 'Quality of Life', 'Difficulty', 'Content', 'Total Conversions', 'Utilities', 'Other'];
const LICENSES = ['CC BY 4.0', 'CC BY-NC 4.0', 'CC BY-NC-ND 4.0', 'MIT', 'All rights reserved', 'Other (see description)'];

export function PublishPage() {
  const status = useApp((s) => s.community);
  const navigate = useApp((s) => s.navigate);
  const [tab, setTab] = useState<Tab>('mod');
  const signedIn = !!status?.user;
  return (
    <div className="page">
      <div className="toolbar">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'mod', label: 'Publish a mod', icon: <Upload size={14} /> },
            { value: 'modpack', label: 'Publish a modpack', icon: <Boxes size={14} /> },
            { value: 'listings', label: 'My listings', icon: <Package size={14} /> },
            { value: 'patch', label: 'Create patch', icon: <GitCompare size={14} /> }
          ]}
        />
      </div>
      {tab === 'patch' ? (
        <PatchTool />
      ) : !signedIn ? (
        <EmptyState icon={<Upload size={24} />} title="Sign in to publish" action={<Button variant="primary" onClick={() => navigate('community')}>Go to Community</Button>}>
          Publishing happens on an Underune community server. Connect and sign in on the Community page, then come back here. The "Create patch" tool works without an account.
        </EmptyState>
      ) : tab === 'mod' ? (
        <ModWizard onDone={() => setTab('listings')} />
      ) : tab === 'modpack' ? (
        <ModpackPublisher onDone={() => setTab('listings')} />
      ) : (
        <Listings />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- mod wizard

function ModWizard({ onDone }: { onDone: () => void }) {
  const games = useApp((s) => s.games);
  const status = useApp((s) => s.community);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [validating, setValidating] = useState(false);
  const [f, setF] = useState<PublishModInput>({
    name: '', summary: '', description: '', gameId: 'deltarune', category: 'Gameplay', version: '1.0.0', compatibleVersions: [], filePath: '',
    thumbnailPath: null, screenshotPaths: [], dependencies: [], installMethod: 'auto', changelog: 'First release', license: 'CC BY 4.0', knownIssues: ''
  });
  const set = <K extends keyof PublishModInput>(k: K, v: PublishModInput[K]) => setF((p) => ({ ...p, [k]: v }));
  const detected = games.find((g) => g.definition.id === f.gameId)?.installation.version.displayVersion;
  useEffect(() => {
    if (detected && f.compatibleVersions.length === 0) set('compatibleVersions', [detected]);
  }, [detected]);

  const validate = async (path: string, gameId: GameId) => {
    setValidating(true);
    setReport(await api('publish.validateModFile', path, gameId).catch((e) => ({ ok: false, fileName: path, sizeBytes: 0, sha256: '', format: '?', entries: 0, errors: [errorText(e).title], warnings: [], installableFiles: [] })));
    setValidating(false);
  };
  const steps = ['Basics', 'Files', 'Details', 'Preview'];
  const canNext = [
    f.name.trim().length >= 3 && f.summary.trim().length >= 10 && /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}$/.test(f.version),
    !!f.filePath && !!report?.ok,
    f.description.trim().length >= 20 && f.license.length >= 2,
    true
  ][step];

  return (
    <div className="card">
      <div className="row" style={{ gap: 10, marginBottom: 20 }}>
        {steps.map((s, i) => (
          <div key={s} className="row" style={{ gap: 8 }}>
            <span className={`order-num`} style={i <= step ? { background: 'var(--grad-button)', color: 'white' } : undefined}>{i + 1}</span>
            <span style={{ fontWeight: i === step ? 700 : 500, color: i === step ? 'var(--c-text)' : 'var(--c-muted)' }}>{s}</span>
            {i < steps.length - 1 && <ArrowRight size={14} className="faint" />}
          </div>
        ))}
      </div>

      {step === 0 && (
        <div className="col" style={{ gap: 14 }}>
          <div className="row" style={{ gap: 14 }}>
            <div className="grow"><Field label="Mod name"><input className="input" value={f.name} maxLength={80} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Sakura Ruins Remix" /></Field></div>
            <div style={{ width: 160 }}><Field label="Version"><input className="input" value={f.version} maxLength={32} onChange={(e) => set('version', e.target.value)} /></Field></div>
          </div>
          <Field label="Short summary" help="One sentence shown on the mod card (10-200 characters)."><input className="input" value={f.summary} maxLength={200} onChange={(e) => set('summary', e.target.value)} /></Field>
          <div className="row" style={{ gap: 14 }}>
            <div className="grow"><Field label="Game"><select className="select" value={f.gameId} onChange={(e) => { set('gameId', e.target.value as GameId); set('compatibleVersions', []); setReport(null); }}>{Object.values(GAMES).map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</select></Field></div>
            <div className="grow"><Field label="Category"><select className="select" value={f.category} onChange={(e) => set('category', e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field></div>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="col" style={{ gap: 14 }}>
          <Field label="Mod file" help="A .zip, .7z or .rar with your mod files, or a single .xdelta patch. Never include data.win or programs - use Create patch instead.">
            <div className="row">
              <Button icon={<FileUp size={15} />} onClick={async () => { const p = await act(() => api('publish.chooseFile', 'mod')); if (p) { set('filePath', p); void validate(p, f.gameId); } }}>Choose file…</Button>
              <span className="mono truncate grow">{f.filePath || 'No file chosen'}</span>
            </div>
          </Field>
          {validating && <div className="row"><Spinner /> Checking the file the same way the server will…</div>}
          {report && (
            <div className="card flat" style={{ padding: 14 }}>
              <div className="row" style={{ gap: 8, marginBottom: 8 }}>
                {report.ok ? <Badge tone="ok" icon={<CircleCheck size={12} />}>Ready to publish</Badge> : <Badge tone="bad" icon={<XCircle size={12} />}>Needs changes</Badge>}
                <Badge tone="neutral">{report.format}</Badge>
                <Badge tone="neutral">{formatBytes(report.sizeBytes)}</Badge>
                <Badge tone="neutral">{report.installableFiles.length} installable file(s)</Badge>
              </div>
              {report.errors.map((e, i) => <Notice key={i} tone="bad">{e}</Notice>)}
              {report.warnings.map((w, i) => <div key={i} style={{ marginTop: 6 }}><Notice tone="warn">{w}</Notice></div>)}
            </div>
          )}
          <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
            <div className="grow">
              <Field label="Preview image (optional)">
                <div className="row"><Button size="sm" icon={<Image size={14} />} onClick={async () => { const p = await act(() => api('publish.chooseFile', 'image')); if (p) set('thumbnailPath', p); }}>Choose…</Button><span className="mono truncate grow">{f.thumbnailPath ?? 'None'}</span></div>
              </Field>
            </div>
            <div className="grow">
              <Field label={`Screenshots (optional, up to 8) · ${f.screenshotPaths.length} chosen`}>
                <div className="row"><Button size="sm" icon={<Image size={14} />} onClick={async () => { const p = await act(() => api('publish.chooseImages')); if (p) set('screenshotPaths', p.slice(0, 8)); }}>Choose…</Button></div>
              </Field>
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="col" style={{ gap: 14 }}>
          <Field label="Description" help="What the mod changes, how to use it, credits."><textarea className="textarea" style={{ minHeight: 140 }} value={f.description} maxLength={20000} onChange={(e) => set('description', e.target.value)} /></Field>
          <div className="row" style={{ gap: 14 }}>
            <div className="grow"><Field label="Compatible game versions" help={detected ? `Your installed ${GAMES[f.gameId].title} is version ${detected}.` : 'Comma separated, e.g. 1.52'}><input className="input" value={f.compatibleVersions.join(', ')} onChange={(e) => set('compatibleVersions', e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} /></Field></div>
            <div className="grow"><Field label="Requires other mods (optional)" help="Comma separated names"><input className="input" value={f.dependencies.join(', ')} onChange={(e) => set('dependencies', e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} /></Field></div>
          </div>
          <div className="row" style={{ gap: 14 }}>
            <div className="grow"><Field label="License"><select className="select" value={f.license} onChange={(e) => set('license', e.target.value)}>{LICENSES.map((l) => <option key={l}>{l}</option>)}</select></Field></div>
            <div className="grow"><Field label="Installation method"><select className="select" value={f.installMethod} onChange={(e) => set('installMethod', e.target.value as 'auto' | 'manifest')}><option value="auto">Automatic (Underune matches files to the game)</option><option value="manifest">Exact (my archive has underune-mod.json)</option></select></Field></div>
          </div>
          <Field label="Changelog"><textarea className="textarea" value={f.changelog} maxLength={5000} onChange={(e) => set('changelog', e.target.value)} /></Field>
          <Field label="Known issues (optional)"><textarea className="textarea" value={f.knownIssues} maxLength={2000} onChange={(e) => set('knownIssues', e.target.value)} /></Field>
        </div>
      )}

      {step === 3 && (
        <div className="detail-grid" style={{ marginTop: 0 }}>
          <div className="card flat">
            <div className="card-head"><h3>{f.name}</h3><Badge tone="neutral">v{f.version}</Badge></div>
            <p className="muted" style={{ marginBottom: 10 }}>{f.summary}</p>
            <dl className="kv">
              <dt>Game</dt><dd>{GAMES[f.gameId].title}</dd>
              <dt>Category</dt><dd>{f.category}</dd>
              <dt>Creator</dt><dd>{status?.user?.displayName}</dd>
              <dt>File</dt><dd className="mono">{report?.fileName} ({formatBytes(report?.sizeBytes ?? 0)})</dd>
              <dt>Game versions</dt><dd>{f.compatibleVersions.join(', ') || 'Not specified'}</dd>
              <dt>License</dt><dd>{f.license}</dd>
              <dt>Images</dt><dd>{(f.thumbnailPath ? 1 : 0) + f.screenshotPaths.length}</dd>
            </dl>
          </div>
          <div className="col" style={{ gap: 12 }}>
            <Notice tone="info" title="What happens next">The server checks your file again, then your mod waits for a moderator. You can follow its status under "My listings".</Notice>
            <div className="description card flat" style={{ maxHeight: 220 }}>{f.description}</div>
          </div>
        </div>
      )}

      <div className="row" style={{ marginTop: 22 }}>
        <Button icon={<ArrowLeft size={15} />} disabled={step === 0} onClick={() => setStep(step - 1)}>Back</Button>
        <div className="spacer" />
        {step < 3 ? (
          <Button variant="primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Next <ArrowRight size={15} /></Button>
        ) : (
          <Button variant="primary" busy={busy} icon={<Send size={15} />} onClick={async () => { setBusy(true); const r = await act(() => api('publish.publishMod', f), 'Submitted for review'); setBusy(false); if (r) onDone(); }}>Submit for review</Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- modpack publisher

function ModpackPublisher({ onDone }: { onDone: () => void }) {
  const instances = useApp((s) => s.instances);
  const [instanceId, setInstanceId] = useState(instances[0]?.id ?? '');
  const [mods, setMods] = useState<import('@shared/types').InstalledMod[]>([]);
  const [name, setName] = useState('');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [version, setVersion] = useState('1.0');
  const [thumb, setThumb] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inst = instances.find((i) => i.id === instanceId);
  useEffect(() => {
    if (instanceId) void api('mods.installed', { instanceId }).then(setMods);
  }, [instanceId]);
  const refs = useMemo(() => mods.filter((m) => m.enabled && m.source !== 'local' && m.sourceFileId).sort((a, b) => a.loadOrder - b.loadOrder), [mods]);
  const localCount = mods.filter((m) => m.enabled && m.source === 'local').length;
  return (
    <div className="card">
      <div className="card-head"><div className="icon-tile"><Boxes size={16} /></div><h3>Publish a modpack from one of your instances</h3></div>
      <div className="col" style={{ gap: 14 }}>
        <Field label="Instance"><select className="select" value={instanceId} onChange={(e) => setInstanceId(e.target.value)}>{instances.map((i) => <option key={i.id} value={i.id}>{i.name} ({GAMES[i.gameId].title})</option>)}</select></Field>
        <div className="card flat" style={{ padding: 12 }}>
          <strong>{refs.length} published mod(s) will be referenced</strong>
          <div className="col" style={{ gap: 4, marginTop: 8 }}>{refs.map((m, i) => <div key={m.id} className="muted" style={{ fontSize: 12.5 }}>{i + 1}. {m.name} · {m.source}</div>)}</div>
          {localCount > 0 && <div style={{ marginTop: 10 }}><Notice tone="warn">{localCount} mod(s) were installed from files and cannot be referenced. Publish them as mods first, or share the setup as a .underunepack (Modpacks → Export).</Notice></div>}
        </div>
        <div className="row" style={{ gap: 14 }}><div className="grow"><Field label="Modpack name"><input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field></div><div style={{ width: 140 }}><Field label="Version"><input className="input" value={version} onChange={(e) => setVersion(e.target.value)} /></Field></div></div>
        <Field label="Short summary"><input className="input" value={summary} maxLength={200} onChange={(e) => setSummary(e.target.value)} /></Field>
        <Field label="Description"><textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="row"><Button size="sm" icon={<Image size={14} />} onClick={async () => setThumb((await act(() => api('publish.chooseFile', 'image'))) ?? null)}>Preview image…</Button><span className="mono truncate">{thumb ?? 'None'}</span></div>
        <div>
          <Button variant="primary" busy={busy} disabled={!inst || refs.length === 0 || name.length < 3 || summary.length < 10 || description.length < 20} icon={<Send size={15} />} onClick={async () => {
            setBusy(true);
            const r = await act(() => api('publish.publishModpack', {
              name, summary, description, gameId: inst!.gameId, version, chapter: inst!.selectedChapter, thumbnailPath: thumb, screenshotPaths: [], compatibleVersions: [], changelog: 'Initial release',
              mods: refs.map((m) => ({ source: m.source as 'gamebanana', modId: m.sourceModId, fileId: m.sourceFileId!, name: m.name }))
            }), 'Modpack submitted for review');
            setBusy(false);
            if (r) onDone();
          }}>Submit for review</Button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- my listings

function Listings() {
  const [list, setList] = useState<MyListing[] | null>(null);
  const [editing, setEditing] = useState<MyListing | null>(null);
  const [versioning, setVersioning] = useState<MyListing | null>(null);
  const load = () => api('publish.myListings').then(setList).catch(() => setList([]));
  useEffect(() => {
    void load();
  }, []);
  const tone = (s: MyListing['status']) => (s === 'approved' ? 'ok' : s === 'pending' ? 'info' : s === 'rejected' ? 'bad' : 'neutral');
  if (list === null) return <Spinner />;
  if (list.length === 0) return <EmptyState icon={<Package size={24} />} title="Nothing published yet">Your mods and modpacks appear here with their review status and download counts.</EmptyState>;
  return (
    <div className="card">
      <table className="table">
        <thead><tr><th>Name</th><th>Game</th><th>Status</th><th>Version</th><th>Downloads</th><th>Updated</th><th /></tr></thead>
        <tbody>
          {list.map((l) => (
            <tr key={l.id}>
              <td><strong>{l.name}</strong> <Badge tone="neutral">{l.kind}</Badge></td>
              <td>{GAMES[l.gameId].title}</td>
              <td><Badge tone={tone(l.status)}>{l.status}</Badge>{l.statusReason && <div className="muted" style={{ fontSize: 12 }}>{l.statusReason}</div>}</td>
              <td>{l.latestVersion ?? '—'}</td>
              <td>{l.downloads.toLocaleString()}</td>
              <td>{formatRelative(l.updatedAt)}</td>
              <td className="nowrap">
                {l.kind === 'mod' && <Button size="sm" icon={<Pencil size={13} />} onClick={() => setEditing(l)}>Edit</Button>}{' '}
                {l.kind === 'mod' && <Button size="sm" icon={<Upload size={13} />} onClick={() => setVersioning(l)}>New version</Button>}{' '}
                {l.status !== 'withdrawn' && <Button size="sm" variant="danger" onClick={async () => { await act(() => api('publish.withdraw', l.kind, l.id), 'Withdrawn'); await load(); }}>Withdraw</Button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && <EditModal listing={editing} onClose={async () => { setEditing(null); await load(); }} />}
      {versioning && <VersionModal listing={versioning} onClose={async () => { setVersioning(null); await load(); }} />}
    </div>
  );
}

function EditModal({ listing, onClose }: { listing: MyListing; onClose: () => void }) {
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [knownIssues, setKnownIssues] = useState('');
  return (
    <Modal title={`Edit "${listing.name}"`} subtitle="Leave a field empty to keep it unchanged." onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => {
      const patch: Record<string, string> = {};
      if (summary) patch.summary = summary;
      if (description) patch.description = description;
      if (knownIssues) patch.knownIssues = knownIssues;
      if (await act(() => api('publish.updateMod', listing.id, patch), 'Listing updated')) onClose();
    }}>Save</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <Field label="Summary"><input className="input" value={summary} maxLength={200} onChange={(e) => setSummary(e.target.value)} /></Field>
        <Field label="Description"><textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Known issues"><textarea className="textarea" value={knownIssues} onChange={(e) => setKnownIssues(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function VersionModal({ listing, onClose }: { listing: MyListing; onClose: () => void }) {
  const [version, setVersion] = useState('');
  const [changelog, setChangelog] = useState('');
  const [file, setFile] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`New version of "${listing.name}"`} subtitle={`Current: ${listing.latestVersion ?? 'none'}. The new version is reviewed before players get it.`} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!version || !file || changelog.length < 3} onClick={async () => { setBusy(true); const r = await act(() => api('publish.uploadModVersion', listing.id, { version, changelog, filePath: file!, compatibleVersions: [] }), 'New version submitted'); setBusy(false); if (r) onClose(); }}>Upload</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <Field label="Version"><input className="input" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="1.1.0" /></Field>
        <Field label="What changed"><textarea className="textarea" value={changelog} onChange={(e) => setChangelog(e.target.value)} /></Field>
        <div className="row"><Button size="sm" icon={<FileUp size={14} />} onClick={async () => setFile((await act(() => api('publish.chooseFile', 'mod'))) ?? null)}>Choose file…</Button><span className="mono truncate">{file ?? 'No file chosen'}</span></div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- create patch

function PatchTool() {
  const games = useApp((s) => s.games);
  const [original, setOriginal] = useState<string | null>(null);
  const [modified, setModified] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PatchCreationResult | null>(null);
  const quick = games
    .filter((g) => !g.locked && g.installation.path)
    .flatMap((g) => {
      const d = dataLocation(g.installation.path!, g.installation.executable);
      return [
        { label: `${g.definition.title} · ${d.file}`, path: `${d.dir}${d.sep}${d.file}` },
        ...g.installation.chapters.filter((c) => c.available).map((c) => ({ label: `${g.definition.title} · Chapter ${c.number} ${d.file}`, path: `${d.dir}${d.sep}${c.folder}${d.sep}${d.file}` }))
      ];
    });
  return (
    <div className="card" style={{ maxWidth: 900 }}>
      <div className="card-head"><div className="icon-tile"><GitCompare size={16} /></div><h3>Create an xdelta patch</h3></div>
      <p className="muted" style={{ marginBottom: 16 }}>
        Share only your changes, not the game. Pick the original data.win (from your installation) and your modified data.win. Underune writes a standard
        .xdelta patch that players can install with Underune, xdelta3 or Delta Patcher.
      </p>
      <div className="col" style={{ gap: 14 }}>
        <Field label="1. Original file (unmodified)">
          <div className="row wrap">
            <select className="select" style={{ maxWidth: 380 }} value={original ?? ''} onChange={(e) => setOriginal(e.target.value || null)}>
              <option value="">Choose from your installation…</option>
              {quick.map((q) => <option key={q.path} value={q.path}>{q.label}</option>)}
            </select>
            <Button size="sm" onClick={async () => setOriginal((await act(() => api('publish.chooseFile', 'mod'))) ?? original)}>Browse…</Button>
            <span className="mono truncate grow">{original}</span>
          </div>
        </Field>
        <Field label="2. Your modified file">
          <div className="row"><Button size="sm" onClick={async () => setModified((await act(() => api('publish.chooseFile', 'mod'))) ?? modified)}>Browse…</Button><span className="mono truncate grow">{modified ?? 'No file chosen'}</span></div>
        </Field>
        <div>
          <Button variant="primary" busy={busy} disabled={!original || !modified} icon={<GitCompare size={15} />} onClick={async () => { setBusy(true); const r = await act(() => api('publish.createPatch', { originalPath: original!, modifiedPath: modified! })); setBusy(false); if (r) setResult(r); }}>Create patch…</Button>
        </div>
        {result && (
          <Notice tone="ok" title={`Patch created: ${formatBytes(result.patchSizeBytes)}`}>
            Saved to {result.outputPath}. {formatBytes(result.copiedBytes)} reused from the original, {formatBytes(result.addedBytes)} of new data. Publish this .xdelta file (or a .zip containing it) - never the data.win itself.
          </Notice>
        )}
        <div className="muted" style={{ fontSize: 12 }}>
          Tip: a patch only applies to the exact original file it was made from. Mention the game version
          {games.find((g) => g.installation.version.displayVersion && !g.locked) ? ` (for example ${games.filter((g) => !g.locked && g.installation.version.displayVersion).map((g) => `${g.definition.title} ${g.installation.version.displayVersion}`).join(', ')})` : ''} in your mod's description.
        </div>
      </div>
    </div>
  );
}
/* Made by Crumbs + 21kid */
