import { useEffect, useState } from 'react';
import type { SceneTheme } from '../scene/themes';
import type { MechanicTipLevelId, OnboardingGuideState } from './onboarding';

interface MechanicTipContent {
  tag: string;
  title: string;
  description: string;
}

const MECHANIC_TIPS: Record<MechanicTipLevelId, MechanicTipContent> = {
  level07: {
    tag: '新机关 · 分光',
    title: 'T 型分光镜',
    description: '主口入光一分为二，侧翼入光可单路导回主口；长按可预演下一转光路。',
  },
  level08: {
    tag: '新机关 · 升降',
    title: '光感升降台',
    description: '底座受光自动升至二层，可托举灯灵或墨玉石；升起后的立柱会挡住后续光线。',
  },
  level19: {
    tag: '新机关 · 垂光',
    title: '竖直折光镜',
    description: '仰天镜将水平光折向高空，俯地镜承接垂光折回水平；垂直光束会直接穿透光影桥。',
  },
  level31: {
    tag: '新机关 · 游镜',
    title: '游镜石',
    description: '游镜石可推动但不可旋转，双面 45° 斜镜会折转水平光束，并在背后遮出阴影。',
  },
};

function MechanicDiagram({ levelId, isDark }: { levelId: MechanicTipLevelId; isDark: boolean }) {
  const strokeInk = isDark ? '#DCE6F2' : '#4A4238';
  const beamColor = '#F6C667';
  const crystalColor = '#4CD3C6';
  const accentColor = '#C86D51';

  if (levelId === 'level07') {
    return (
      <svg viewBox="0 0 64 52" className="h-12 w-14 shrink-0" aria-hidden="true">
        <line x1="6" y1="26" x2="26" y2="26" stroke={beamColor} strokeWidth="3.2" strokeLinecap="round" />
        <line x1="34" y1="20" x2="34" y2="7" stroke={beamColor} strokeWidth="2.8" strokeLinecap="round" />
        <line x1="34" y1="32" x2="34" y2="45" stroke={beamColor} strokeWidth="2.8" strokeLinecap="round" />
        <polygon points="26,26 34,17 42,26 34,35" fill={crystalColor} fillOpacity="0.32" stroke={crystalColor} strokeWidth="2" />
        <path d="M31 10 L34 6 L37 10 M31 42 L34 46 L37 42" fill="none" stroke={beamColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="44" y="19" width="4" height="14" rx="1.5" fill={strokeInk} opacity="0.65" />
      </svg>
    );
  }

  if (levelId === 'level08') {
    return (
      <svg viewBox="0 0 64 52" className="h-12 w-14 shrink-0" aria-hidden="true">
        <line x1="6" y1="40" x2="26" y2="40" stroke={beamColor} strokeWidth="3.2" strokeLinecap="round" />
        <rect x="27" y="21" width="16" height="23" rx="2" fill={strokeInk} fillOpacity="0.22" stroke={strokeInk} strokeWidth="1.8" />
        <rect x="22" y="16" width="26" height="6" rx="2" fill={beamColor} fillOpacity="0.45" stroke={accentColor} strokeWidth="1.8" />
        <path d="M54 34 L54 16 M50 20 L54 16 L58 20" fill="none" stroke={accentColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <line x1="46" y1="40" x2="54" y2="40" stroke={strokeInk} strokeWidth="1.6" strokeDasharray="2 2.5" opacity="0.55" />
      </svg>
    );
  }

  if (levelId === 'level31') {
    return (
      <svg viewBox="0 0 64 52" className="h-12 w-14 shrink-0" aria-hidden="true">
        {/* Incoming beam from West reflecting North */}
        <line x1="6" y1="28" x2="29" y2="28" stroke={beamColor} strokeWidth="3" strokeLinecap="round" />
        <line x1="32" y1="25" x2="32" y2="6" stroke={beamColor} strokeWidth="3" strokeLinecap="round" />
        <path d="M29 10 L32 6 L35 10" fill="none" stroke={beamColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        {/* Shadow cast behind Mirror Block */}
        <line x1="46" y1="28" x2="58" y2="28" stroke={strokeInk} strokeWidth="1.6" strokeDasharray="2.5 2.5" opacity="0.5" />
        {/* Pale jade pushable square body + 45-deg cyan double-sided mirror ridge */}
        <rect x="21" y="17" width="22" height="22" rx="3" fill={isDark ? '#BDD0DA' : '#E7EDE5'} fillOpacity="0.88" stroke="#A5844A" strokeWidth="1.8" />
        <line x1="23" y1="37" x2="41" y2="19" stroke={crystalColor} strokeWidth="4.2" strokeLinecap="round" />
        <line x1="23" y1="37" x2="41" y2="19" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
        {/* Push indicator arrow below */}
        <path d="M23 45 L41 45 M37 42 L41 45 L37 48" fill="none" stroke={accentColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 64 52" className="h-12 w-14 shrink-0" aria-hidden="true">
      <line x1="6" y1="39" x2="22" y2="39" stroke={beamColor} strokeWidth="2.8" strokeLinecap="round" />
      <line x1="25" y1="36" x2="25" y2="15" stroke={beamColor} strokeWidth="2.8" strokeLinecap="round" />
      <line x1="28" y1="13" x2="54" y2="13" stroke={beamColor} strokeWidth="2.8" strokeLinecap="round" />
      <polygon points="18,43 30,43 30,31" fill={crystalColor} fillOpacity="0.34" stroke={crystalColor} strokeWidth="1.8" />
      <polygon points="20,9 32,9 20,21" fill={crystalColor} fillOpacity="0.34" stroke={crystalColor} strokeWidth="1.8" />
      <line x1="14" y1="26" x2="40" y2="26" stroke={strokeInk} strokeWidth="1.6" strokeDasharray="3 2.5" opacity="0.55" />
      <path d="M50 10 L55 13 L50 16" fill="none" stroke={beamColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

interface OnboardingGuideBubbleProps {
  guide: OnboardingGuideState | null;
  theme: SceneTheme;
  onDismiss: (levelId: 'level01' | 'level02') => void;
}

export function OnboardingGuideBubble({ guide, theme, onDismiss }: OnboardingGuideBubbleProps) {
  const [rendered, setRendered] = useState<OnboardingGuideState | null>(guide);
  const visible = guide !== null;

  useEffect(() => {
    if (guide) {
      setRendered(guide);
      return;
    }
    if (!rendered) return;
    const timer = window.setTimeout(() => {
      setRendered(null);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [guide, rendered]);

  if (!rendered) return null;

  return (
    <div className="pointer-events-none flex justify-center px-1">
      <div
        role="status"
        data-testid="onboarding-guide-bubble"
        data-stage={rendered.stageId}
        className={`pointer-events-none relative flex max-w-[336px] items-start gap-2 rounded-2xl border py-2 pr-8 pl-3 text-left text-xs leading-relaxed shadow-sm backdrop-blur-sm transition-all duration-200 ${
          theme.ui.surface
        } ${theme.ui.textPrimary} ${
          visible ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0'
        }`}
      >
        <span
          aria-hidden="true"
          className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#E6A938] shadow-[0_0_8px_rgba(230,169,56,0.75)]"
        />
        <span>{rendered.text}</span>
        <button
          type="button"
          data-testid="onboarding-guide-dismiss"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss(rendered.levelId);
          }}
          aria-label="关闭引导提示"
          className={`pointer-events-auto absolute top-1.5 right-1.5 flex h-5 w-5 cursor-pointer touch-manipulation items-center justify-center rounded-full text-xs leading-none transition active:scale-90 ${theme.ui.textSecondary}`}
        >
          ×
        </button>
      </div>
    </div>
  );
}

interface MechanicTipCardProps {
  levelId: MechanicTipLevelId;
  theme: SceneTheme;
  onAcknowledge: () => void;
}

export function MechanicTipCard({ levelId, theme, onAcknowledge }: MechanicTipCardProps) {
  const tip = MECHANIC_TIPS[levelId];
  return (
    <div
      role="region"
      aria-label={`${tip.title}说明`}
      data-testid={`mechanic-tip-card-${levelId}`}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={`pointer-events-auto w-full max-w-md rounded-2xl border p-3.5 shadow-lg backdrop-blur-md transition-colors duration-300 ${theme.ui.surfaceSolid}`}
    >
      <div className="flex items-center gap-3">
        <div
          className={`flex items-center justify-center rounded-xl border p-1.5 ${theme.ui.border} ${theme.ui.surfaceMuted}`}
        >
          <MechanicDiagram levelId={levelId} isDark={theme.isDark} />
        </div>
        <div className="min-w-0 flex-1">
          <span className={`text-[10px] font-semibold tracking-wider uppercase ${theme.ui.accent}`}>
            {tip.tag}
          </span>
          <h3 className={`mt-0.5 text-sm font-semibold ${theme.ui.textPrimary}`}>{tip.title}</h3>
          <p className={`mt-1 text-xs leading-relaxed ${theme.ui.textSecondary}`}>
            {tip.description}
          </p>
        </div>
      </div>

      <div className="mt-3 flex justify-end">
        <button
          type="button"
          data-testid="mechanic-tip-dismiss"
          onClick={onAcknowledge}
          className={`cursor-pointer touch-manipulation rounded-xl px-4 py-1.5 text-xs font-semibold tracking-wide shadow-xs transition active:scale-95 ${theme.ui.primaryBtn}`}
        >
          知道了
        </button>
      </div>
    </div>
  );
}
