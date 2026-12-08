import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/* ------------------------------- toasts ------------------------------- */

export type ToastTone = 'info' | 'success' | 'error' | 'gift';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

type Notify = (message: string, tone?: ToastTone) => void;

const ToastCtx = createContext<Notify>(() => undefined);

export function useToast(): Notify {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const notify = useCallback<Notify>((message, tone = 'info') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  return (
    <ToastCtx.Provider value={notify}>
      {children}
      <div className="toast-wrap" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="toast" data-tone={t.tone}>
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ------------------------------- avatar ------------------------------- */

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg,#7c3aed,#ec4899)',
  'linear-gradient(135deg,#0ea5e9,#22d3ee)',
  'linear-gradient(135deg,#f59e0b,#ef4444)',
  'linear-gradient(135deg,#10b981,#84cc16)',
  'linear-gradient(135deg,#8b5cf6,#22d3ee)',
];

export function Avatar({
  name,
  url,
  size = 46,
  speaking = false,
  muted = false,
}: {
  name: string;
  url?: string | null;
  size?: number;
  speaking?: boolean;
  muted?: boolean;
}) {
  const initials = useMemo(() => {
    const parts = name.trim().split(/\s+/).slice(0, 2);
    return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || 'V';
  }, [name]);

  const gradient = useMemo(() => {
    let hash = 0;
    for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 997;
    return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
  }, [name]);

  return (
    <div
      className={`avatar${speaking ? ' avatar-ring' : ''}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.36),
        background: url ? undefined : gradient,
        opacity: muted ? 0.55 : 1,
      }}
      aria-hidden="true"
    >
      {url ? <img src={url} alt="" loading="lazy" /> : initials}
    </div>
  );
}

/* ------------------------------- modal ------------------------------- */

export function Modal({
  open,
  onClose,
  title,
  children,
  center = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  center?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="overlay"
      data-center={center}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="sheet">
        <div className="sheet-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ------------------------------- misc ------------------------------- */

export function Spinner() {
  return <span className="spinner" aria-label="Loading" />;
}

export function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">
        {icon}
      </span>
      {text}
    </div>
  );
}

export function MicMeter({ level, bars = 5 }: { level: number; bars?: number }) {
  return (
    <div className="mic-meter" aria-hidden="true">
      {Array.from({ length: bars }).map((_, i) => {
        const threshold = (i + 1) / bars;
        const height = level >= threshold ? 4 + threshold * 10 : 3;
        return <i key={i} style={{ height: `${height}px`, opacity: level >= threshold ? 1 : 0.35 }} />;
      })}
    </div>
  );
}

export function GoldPill({ gold }: { gold: number }) {
  return (
    <span className="pill pill-gold" aria-label={`${gold} Gold`}>
      🪙 {gold.toLocaleString()}
    </span>
  );
}
