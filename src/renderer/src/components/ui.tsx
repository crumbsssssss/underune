/**
 * Small reusable building blocks used by every page.
 */
import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import type { InstallStatus } from '@shared/types';
import type { ThemeId } from '@shared/settings';
import { useApp } from '../store';
import logoPurple from '../assets/logos/purple.svg';
import logoBlossom from '../assets/logos/blossom.svg';
import logoDark from '../assets/logos/dark.svg';
import logoWhite from '../assets/logos/white.svg';
import logoCrimson from '../assets/logos/crimson.svg';
import logoWhitePurple from '../assets/logos/white-purple.svg';
import logoOcean from '../assets/logos/ocean.svg';
import logoEmerald from '../assets/logos/emerald.svg';
import logoSunset from '../assets/logos/sunset.svg';
import logoGolden from '../assets/logos/golden.svg';
import logoSky from '../assets/logos/sky.svg';
import logoCaramel from '../assets/logos/caramel.svg';
import { customLogoSvg } from '@shared/themePalette';

// ---------------------------------------------------------------- Logo

/**
 * Every theme has its own logo. The main process switches the window,
 * taskbar / Dock and tray icon to the same design (build/theme-icons).
 */
const LOGOS: Record<Exclude<ThemeId, 'custom'>, string> = {
  purple: logoPurple,
  blossom: logoBlossom,
  dark: logoDark,
  white: logoWhite,
  crimson: logoCrimson,
  'white-purple': logoWhitePurple,
  ocean: logoOcean,
  emerald: logoEmerald,
  sunset: logoSunset,
  golden: logoGolden,
  sky: logoSky,
  caramel: logoCaramel
};

/** The logo image for a theme; the Custom theme's logo is drawn from the user's two colours. */
export function logoFor(theme: ThemeId, colors?: { main: string; side: string }): string {
  if (theme === 'custom') {
    const c = colors ?? { main: '#8B5CF6', side: '#14101F' };
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(customLogoSvg(c.main, c.side))}`;
  }
  return LOGOS[theme] ?? logoPurple;
}

/**
 * Original Underune mark: a rune badge whose "U" holds a gem (or a blossom).
 * The artwork lives in assets/logos/<theme>.svg so the app icons
 * (scripts/make-icons.cjs) and the UI always use the exact same design.
 */
export function Logo({ size = 34, glow = false }: { size?: number; glow?: boolean }) {
  const theme = useApp((s) => s.settings?.appearance.theme) ?? 'purple';
  const colors = useApp((s) => s.settings?.appearance.customColors);
  return (
    <img
      src={logoFor(theme, colors)}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      style={{ flexShrink: 0, filter: glow ? 'drop-shadow(0 6px 18px rgba(var(--rgb-primary), 0.5))' : 'drop-shadow(0 3px 8px rgba(var(--rgb-deep), 0.35))' }}
    />
  );
}

// ---------------------------------------------------------------- Button

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'white' | 'ghost' | 'danger' | 'default';
  size?: 'sm' | 'lg' | 'md';
  icon?: ReactNode;
  busy?: boolean;
  iconOnly?: boolean;
};

export function Button({ variant = 'default', size = 'md', icon, busy, iconOnly, children, className = '', disabled, ...rest }: BtnProps) {
  const cls = ['btn', variant !== 'default' ? variant : '', size !== 'md' ? size : '', iconOnly ? 'icon' : '', className].filter(Boolean).join(' ');
  return (
    <button className={cls} disabled={disabled || busy} {...rest}>
      {busy ? <span className="spinner" /> : icon}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- Badges

export function Badge({ tone = 'neutral', children, icon }: { tone?: 'ok' | 'warn' | 'bad' | 'info' | 'accent' | 'neutral' | 'solid'; children: ReactNode; icon?: ReactNode }) {
  return (
    <span className={`badge ${tone}`}>
      {icon}
      {children}
    </span>
  );
}

const STATUS_TEXT: Record<InstallStatus, { text: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral' }> = {
  installed: { text: 'Installed', tone: 'ok' },
  'not-installed': { text: 'Not installed', tone: 'neutral' },
  scanning: { text: 'Scanning…', tone: 'info' },
  'needs-verification': { text: 'Verification required', tone: 'warn' },
  'invalid-path': { text: 'Invalid location', tone: 'bad' },
  'files-missing': { text: 'Game files missing', tone: 'bad' }
};

export function StatusBadge({ status }: { status: InstallStatus }) {
  const s = STATUS_TEXT[status];
  return (
    <Badge tone={s.tone} icon={status === 'scanning' ? <span className="spinner" style={{ width: 11, height: 11 }} /> : undefined}>
      {s.text}
    </Badge>
  );
}

// ---------------------------------------------------------------- feedback

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} />;
}

export function Progress({ value, active = false, large = false }: { value: number | null; active?: boolean; large?: boolean }) {
  const indeterminate = value === null;
  return (
    <div className={`progress ${active ? 'active' : ''} ${indeterminate ? 'indeterminate' : ''} ${large ? 'lg' : ''}`}>
      <span style={{ width: `${Math.round((value ?? 0) * 100)}%` }} />
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action && <div style={{ marginTop: 6 }}>{action}</div>}
    </div>
  );
}

export function Notice({ tone = 'info', title, children }: { tone?: 'info' | 'warn' | 'bad' | 'ok'; title?: string; children: ReactNode }) {
  const Icon = tone === 'warn' ? TriangleAlert : tone === 'bad' ? CircleAlert : tone === 'ok' ? CircleCheck : Info;
  return (
    <div className={`notice ${tone}`}>
      <Icon size={18} />
      <div>
        {title && <div className="notice-title">{title}</div>}
        <div className="muted" style={{ color: 'var(--c-text-2)' }}>
          {children}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- inputs

export function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? 'on' : ''}`} disabled={disabled} onClick={() => onChange(!on)} />;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode; icon?: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {help && <div className="help">{help}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- overlays

export function Modal({ title, subtitle, icon, onClose, children, footer, wide }: { title: string; subtitle?: string; icon?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Rendered into <body> through a portal: a parent with `transform` (e.g. a
  // hovered card) would otherwise trap the fixed-position overlay inside it.
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          {icon && <div className="card-head" style={{ margin: 0 }}><div className="icon-tile">{icon}</div></div>}
          <div className="grow">
            <h2>{title}</h2>
            {subtitle && <p className="muted" style={{ marginTop: 4 }}>{subtitle}</p>}
          </div>
          <Button variant="ghost" iconOnly size="sm" onClick={onClose} aria-label="Close" icon={<X size={16} />} />
        </div>
        {children}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
}

export function Menu({ trigger, items }: { trigger: (open: () => void) => ReactNode; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="menu-anchor" ref={ref}>
      {trigger(() => setOpen((o) => !o))}
      {open && (
        <div className="menu" role="menu">
          {items.map((it, i) =>
            it.divider ? (
              <hr key={i} />
            ) : (
              <button
                key={i}
                role="menuitem"
                className={it.danger ? 'danger' : ''}
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onClick?.();
                }}
              >
                {it.icon}
                {it.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

export function Confirm({ title, message, confirmLabel, danger, onConfirm, onClose }: { title: string; message: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => Promise<unknown> | void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
                onClose();
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="muted" style={{ color: 'var(--c-text-2)' }}>{message}</div>
    </Modal>
  );
}
/* Made by Crumbs + 21kid */
