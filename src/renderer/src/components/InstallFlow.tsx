/**
 * The install dialog: download -> review plan -> install -> done.
 *
 * If the plan needs no answers (and the user did not ask to always confirm),
 * installation starts immediately, so a typical mod is a single click.
 */
import { useEffect, useRef, useState } from 'react';
import { CircleCheck, Download, FileArchive, Package, ShieldAlert, TriangleAlert } from 'lucide-react';
import { formatBytes, formatSpeed } from '@shared/format';
import type { InstallPlan, InstalledMod } from '@shared/types';
import { api, errorText } from '../api';
import { useApp } from '../store';
import { Badge, Button, Modal, Notice, Progress, Spinner } from './ui';

export type InstallRequest =
  | { kind: 'remote'; source: 'gamebanana' | 'gamejolt' | 'underune'; modId: string; fileId: string; instanceId: string; gameId: string; label: string }
  | { kind: 'local'; instanceId: string; filePath?: string; label: string }
  | { kind: 'update'; installedModId: string; label: string };

type Phase = 'preparing' | 'review' | 'installing' | 'done' | 'error';

export function InstallFlow({ request, onClose }: { request: InstallRequest; onClose: (installed?: InstalledMod) => void }) {
  const [phase, setPhase] = useState<Phase>('preparing');
  const [plan, setPlan] = useState<InstallPlan | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<InstalledMod | null>(null);
  const [error, setError] = useState<{ title: string; hint?: string } | null>(null);
  const started = useRef(false);
  const downloads = useApp((s) => s.downloads);
  const tasks = useApp((s) => s.tasks);
  const instances = useApp((s) => s.instances);
  const active = downloads.find((d) => (d.state === 'downloading' || d.state === 'verifying' || d.state === 'queued') && d.label.startsWith(request.label));
  const installTask = tasks.find((t) => !t.done && t.label.startsWith('Installing'));

  const install = async (p: InstallPlan, a: Record<string, string>) => {
    setPhase('installing');
    try {
      const mod = await api('mods.confirmInstall', p.planId, a);
      setResult(mod);
      setPhase('done');
    } catch (err) {
      setError(errorText(err));
      setPhase('error');
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const p =
          request.kind === 'remote'
            ? await api('mods.prepareRemote', { source: request.source, modId: request.modId, fileId: request.fileId, instanceId: request.instanceId, gameId: request.gameId as never })
            : request.kind === 'local'
              ? await api('mods.prepareLocal', { instanceId: request.instanceId, filePath: request.filePath })
              : await api('mods.prepareUpdate', request.installedModId);
        if (!p) return onClose();
        setPlan(p);
        setAnswers(Object.fromEntries(p.choices.map((c) => [c.id, c.defaultOptionId])));
        if (p.canInstall && !p.needsUserInput) await install(p, {});
        else setPhase('review');
      } catch (err) {
        setError(errorText(err));
        setPhase('error');
      }
    })();
  }, []);

  const close = () => {
    if (plan && phase === 'review') void api('mods.discardPlan', plan.planId).catch(() => undefined);
    onClose(result ?? undefined);
  };
  const instanceName = plan ? instances.find((i) => i.id === plan.instanceId)?.name : undefined;

  return (
    <Modal
      wide
      title={phase === 'done' ? 'Mod installed' : `Install ${plan?.modName ?? request.label}`}
      subtitle={instanceName ? `Into instance "${instanceName}"` : undefined}
      icon={<Package size={18} />}
      onClose={close}
      footer={
        phase === 'review' ? (
          <>
            <Button onClick={close}>Cancel</Button>
            <Button variant="primary" disabled={!plan?.canInstall} onClick={() => plan && install(plan, answers)} data-testid="confirm-install">
              Install
            </Button>
          </>
        ) : phase === 'done' || phase === 'error' ? (
          <Button variant="primary" onClick={close}>Close</Button>
        ) : undefined
      }
    >
      {phase === 'preparing' && (
        <div className="col" style={{ gap: 14 }}>
          <div className="row"><Spinner /><strong>{active ? (active.state === 'verifying' ? 'Verifying checksum…' : 'Downloading…') : 'Checking the mod files…'}</strong></div>
          {active && (
            <>
              <Progress value={active.totalBytes ? active.receivedBytes / active.totalBytes : null} active large />
              <div className="muted" style={{ fontSize: 12.5 }}>
                {formatBytes(active.receivedBytes)} {active.totalBytes ? `of ${formatBytes(active.totalBytes)}` : ''} · {formatSpeed(active.speedBps)}
              </div>
            </>
          )}
          <Notice tone="info">Underune opens the download safely, checks every file name and plans where each file goes. Nothing in your game changes yet.</Notice>
        </div>
      )}

      {phase === 'review' && plan && <PlanReview plan={plan} answers={answers} setAnswers={setAnswers} />}

      {phase === 'installing' && (
        <div className="col" style={{ gap: 14 }}>
          <div className="row"><Spinner /><strong>Installing…</strong></div>
          <Progress value={installTask?.progress ?? null} active large />
          <div className="muted" style={{ fontSize: 12.5 }}>Backing up original files, then applying the mod to a staging copy before anything is replaced.</div>
        </div>
      )}

      {phase === 'done' && result && (
        <div className="col" style={{ gap: 14 }} data-testid="install-done">
          <Notice tone="ok" title={`${result.name} is installed`}>
            {result.files.length} file(s) changed in "{instanceName}". You can disable or uninstall it any time from My Mods - your original files are backed up.
          </Notice>
          {result.warnings.map((w, i) => <Notice key={i} tone="warn">{w}</Notice>)}
        </div>
      )}

      {phase === 'error' && error && (
        <Notice tone="bad" title={error.title}>{error.hint ?? 'Nothing in your game was changed.'}</Notice>
      )}
    </Modal>
  );
}

function PlanReview({ plan, answers, setAnswers }: { plan: InstallPlan; answers: Record<string, string>; setAnswers: (a: Record<string, string>) => void }) {
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <Badge tone="accent" icon={<FileArchive size={12} />}>{plan.archive.format}</Badge>
        <Badge tone="neutral">{formatBytes(plan.archive.sizeBytes)}</Badge>
        <Badge tone="neutral">{plan.detectedFormat}</Badge>
        <span className="faint mono" title="SHA-256 of the downloaded file">sha256 {plan.archive.sha256.slice(0, 16)}…</span>
      </div>
      {plan.errors.map((e, i) => <Notice key={i} tone="bad" title="Cannot install">{e}</Notice>)}
      {plan.choices.map((c) => (
        <div key={c.id} className="card flat" style={{ padding: 14 }}>
          <div style={{ fontWeight: 650, marginBottom: 10 }}>{c.question}</div>
          <div className="col" style={{ gap: 8 }}>
            {c.options.map((o) => (
              <button key={o.id} type="button" className={`radio-card ${answers[c.id] === o.id ? 'selected' : ''}`} onClick={() => setAnswers({ ...answers, [c.id]: o.id })}>
                <span className="dot" />
                <span className="mono">{o.label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {plan.operations.length > 0 && (
        <div className="card flat" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="table">
            <thead><tr><th>From the mod</th><th>Into your game</th><th>Action</th></tr></thead>
            <tbody>
              {plan.operations.map((o, i) => (
                <tr key={i}>
                  <td className="mono selectable" style={{ wordBreak: 'break-all' }}>{o.sourceEntry}</td>
                  <td className="mono selectable" style={{ wordBreak: 'break-all' }}>{o.targetPath}</td>
                  <td>{o.kind === 'patch' ? <Badge tone="info">Patch</Badge> : o.replacesExisting ? <Badge tone="accent">Replace</Badge> : <Badge tone="ok">Add</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {plan.conflicts.map((c) => (
        <Notice key={c.modId} tone="warn" title={`Overlaps with ${c.modName}`}>
          Both change {c.paths.join(', ')}. The mod lower in the load order wins; you can reorder them in My Mods.
        </Notice>
      ))}
      {plan.warnings.map((w, i) => <Notice key={i} tone="warn">{w}</Notice>)}
      {plan.skipped.length > 0 && (
        <details className="card flat" style={{ padding: 14 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            <ShieldAlert size={14} style={{ verticalAlign: -2 }} /> {plan.skipped.length} file(s) will not be installed
          </summary>
          <div className="col" style={{ marginTop: 10, gap: 6 }}>
            {plan.skipped.map((s, i) => (
              <div key={i} className="row" style={{ alignItems: 'flex-start', fontSize: 12.5 }}>
                {s.severity === 'blocked' ? <TriangleAlert size={14} color="var(--c-danger)" /> : s.severity === 'warning' ? <TriangleAlert size={14} color="var(--c-warning)" /> : <CircleCheck size={14} color="var(--c-muted)" />}
                <span className="mono" style={{ minWidth: 0, wordBreak: 'break-all' }}>{s.entry}</span>
                <span className="muted">— {s.reason}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      {plan.canInstall && plan.choices.length === 0 && <Notice tone="info"><Download size={13} style={{ verticalAlign: -2 }} /> Ready to install. Original files are backed up first.</Notice>}
    </div>
  );
}
/* Made by Crumbs + 21kid */
