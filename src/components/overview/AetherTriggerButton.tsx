import type { AetherHudTone } from './capsule/aetherHudModel';

interface AetherTriggerButtonProps {
  onClick: () => void;
  remainingPct: number;
  tone: AetherHudTone;
  isConfigured: boolean;
}

const STROKE_BY_TONE: Record<AetherHudTone, string> = {
  success: 'var(--accent-success-ink)',
  warning: 'var(--accent-warning-ink)',
  danger: 'var(--accent-danger-ink)',
  neutral: 'var(--accent-ink)',
};

export function AetherTriggerButton({
  onClick,
  remainingPct,
  tone,
  isConfigured,
}: AetherTriggerButtonProps) {
  const clampedPct = isConfigured
    ? Math.max(0, Math.min(100, Math.round(remainingPct)))
    : 0;
  const radius = 12.5;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - clampedPct / 100);
  const strokeColor = isConfigured ? STROKE_BY_TONE[tone] : 'var(--text-muted)';

  const label = isConfigured
    ? `Open AETHER 3D Reserve (${clampedPct}% remaining)`
    : 'Open AETHER 3D Reserve';

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="aether-open-modal-btn"
      aria-label={label}
      title={label}
      className="group relative inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent-border)] transition-all shadow-sm shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
    >
      <svg
        viewBox="0 0 32 32"
        className="w-7 h-7 overflow-visible"
        aria-hidden="true"
      >
        {/* Outer precision track ring */}
        <circle
          cx="16"
          cy="16"
          r={radius}
          fill="none"
          stroke="var(--border-subtle)"
          strokeWidth="2.1"
        />
        {/* Live reserve arc */}
        {isConfigured && (
          <circle
            cx="16"
            cy="16"
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            transform="rotate(-90 16 16)"
            className="transition-all duration-300"
          />
        )}
        {/* Engineered Capsule Core Glyph */}
        <rect
          x="12"
          y="9"
          width="8"
          height="14"
          rx="4"
          fill="none"
          stroke="var(--text-primary)"
          strokeWidth="1.5"
          className="group-hover:stroke-[var(--accent-ink)] transition-colors"
        />
        {/* Internal liquid core level */}
        <rect
          x="13.6"
          y={11 + (1 - (isConfigured ? clampedPct / 100 : 0.35)) * 8.5}
          width="4.8"
          height={Math.max(2, (isConfigured ? clampedPct / 100 : 0.35) * 10)}
          rx="2.2"
          fill={strokeColor}
          opacity={isConfigured ? 0.95 : 0.4}
        />
      </svg>
      <span
        aria-hidden="true"
        className="absolute -bottom-1 -right-1 px-1 py-[1px] rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[8px] font-mono font-bold leading-none tracking-tight text-[var(--text-secondary)] group-hover:text-[var(--accent-ink)]"
      >
        3D
      </span>
    </button>
  );
}

export default AetherTriggerButton;
