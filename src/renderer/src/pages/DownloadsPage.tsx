/**
 * Downloads: active, queued, completed and failed downloads with live
 * progress, speed and time left, plus pause/resume/cancel/retry.
 */
import { useMemo, useState } from 'react';
import { ArrowUpDown, CircleCheck, CircleX, Download, FolderOpen, Pause, Play, RotateCcw, ShieldCheck, Trash2, X } from 'lucide-react';
import { formatBytes, formatDuration, formatRelative, formatSpeed } from '@shared/format';
import type { DownloadItem } from '@shared/types';
import { api } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, EmptyState, Progress } from '../components/ui';

type SortKey = 'newest' | 'name' | 'size';

export function DownloadsPage() {
  const downloads = useApp((s) => s.downloads);
  const [sort, setSort] = useState<SortKey>('newest');
  const sorted = useMemo(() => {
    const by: Record<SortKey, (a: DownloadItem, b: DownloadItem) => number> = {
      newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
      name: (a, b) => a.label.localeCompare(b.label),
      size: (a, b) => (b.totalBytes ?? 0) - (a.totalBytes ?? 0)
    };
    return [...downloads].sort(by[sort]);
  }, [downloads, sort]);
  const active = sorted.filter((d) => ['downloading', 'verifying', 'queued', 'paused'].includes(d.state));
  const done = sorted.filter((d) => d.state === 'completed');
  const failed = sorted.filter((d) => d.state === 'failed' || d.state === 'cancelled');

  return (
    <div className="page">
      <div className="toolbar">
        <Badge tone="accent" icon={<Download size={12} />}>{active.length} active</Badge>
        <Badge tone="ok">{done.length} completed</Badge>
        {failed.length > 0 && <Badge tone="bad">{failed.length} failed</Badge>}
        <div className="spacer" />
        <div className="row" style={{ gap: 6 }}>
          <ArrowUpDown size={15} className="muted" />
          <select className="select" style={{ width: 160 }} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort downloads">
            <option value="newest">Newest first</option>
            <option value="name">Name (A–Z)</option>
            <option value="size">Largest first</option>
          </select>
        </div>
        <Button icon={<FolderOpen size={15} />} onClick={() => act(() => api('downloads.openFolder'))}>Open folder</Button>
        <Button icon={<Trash2 size={15} />} disabled={done.length + failed.length === 0} onClick={() => act(() => api('downloads.clearHistory'), 'History cleared')}>Clear history</Button>
      </div>
      {downloads.length === 0 && (
        <EmptyState icon={<Download size={24} />} title="No downloads yet">When you install a mod, its download appears here with live progress. Every file is checked against its published checksum before it is used.</EmptyState>
      )}
      {active.length > 0 && <Section title="Active & queued" items={active} />}
      {done.length > 0 && <Section title="Completed" items={done} />}
      {failed.length > 0 && <Section title="Failed & cancelled" items={failed} />}
    </div>
  );
}

function Section({ title, items }: { title: string; items: DownloadItem[] }) {
  return (
    <>
      <div className="section-title"><h2>{title}</h2></div>
      <div className="col" style={{ gap: 10 }}>{items.map((d) => <DownloadRow key={d.id} d={d} />)}</div>
    </>
  );
}

function DownloadRow({ d }: { d: DownloadItem }) {
  const pct = d.totalBytes ? d.receivedBytes / d.totalBytes : null;
  const icon =
    d.state === 'completed' ? <CircleCheck size={22} color="var(--c-success)" /> : d.state === 'failed' || d.state === 'cancelled' ? <CircleX size={22} color="var(--c-danger)" /> : <Download size={22} color="var(--c-primary-light)" />;
  return (
    <div className="dl-row" data-testid="download-row">
      <div className="thumb" style={{ width: 40, height: 40 }}>{icon}</div>
      <div style={{ minWidth: 0 }}>
        <div className="row" style={{ gap: 8 }}>
          <strong className="truncate">{d.label}</strong>
          {d.verified && <Badge tone="ok" icon={<ShieldCheck size={11} />}>{d.checksum?.algorithm.toUpperCase()} verified</Badge>}
        </div>
        <div className="dl-meta">
          <span>{d.fileName}</span>
          <span>{d.source === 'gamebanana' ? 'GameBanana' : d.source === 'gamejolt' ? 'Game Jolt' : d.source === 'underune' ? 'Underune community' : 'Other'}</span>
          <span>{formatRelative(d.createdAt)}</span>
          {d.error && <span style={{ color: 'var(--c-danger)' }}>{d.error}</span>}
        </div>
      </div>
      <div>
        {d.state === 'completed' ? (
          <span className="muted" style={{ fontSize: 13 }}>{formatBytes(d.totalBytes ?? d.receivedBytes)}</span>
        ) : (
          <>
            <Progress value={d.state === 'queued' ? 0 : pct} active={d.state === 'downloading'} />
            <div className="dl-meta">
              <span>{d.state === 'verifying' ? 'Verifying…' : d.state === 'paused' ? 'Paused' : d.state === 'queued' ? 'Queued' : `${Math.round((pct ?? 0) * 100)}%`}</span>
              <span>{formatBytes(d.receivedBytes)}{d.totalBytes ? ` / ${formatBytes(d.totalBytes)}` : ''}</span>
              {d.state === 'downloading' && <span>{formatSpeed(d.speedBps)}</span>}
              {d.state === 'downloading' && d.etaSeconds !== null && <span>{formatDuration(d.etaSeconds)} left</span>}
            </div>
          </>
        )}
      </div>
      <div className="row" style={{ gap: 6 }}>
        {d.state === 'downloading' && <Button size="sm" iconOnly aria-label="Pause" icon={<Pause size={14} />} onClick={() => act(() => api('downloads.pause', d.id))} />}
        {d.state === 'paused' && <Button size="sm" iconOnly aria-label="Resume" icon={<Play size={14} />} onClick={() => act(() => api('downloads.resume', d.id))} />}
        {(d.state === 'failed' || d.state === 'cancelled') && <Button size="sm" iconOnly aria-label="Retry" icon={<RotateCcw size={14} />} onClick={() => act(() => api('downloads.retry', d.id))} />}
        {['downloading', 'queued', 'paused'].includes(d.state) && <Button size="sm" iconOnly aria-label="Cancel" icon={<X size={14} />} onClick={() => act(() => api('downloads.cancel', d.id))} />}
        {d.state === 'completed' && <Button size="sm" iconOnly aria-label="Show in folder" icon={<FolderOpen size={14} />} onClick={() => act(() => api('downloads.openFolder', d.id))} />}
      </div>
    </div>
  );
}
/* Made by Crumbs + 21kid */
