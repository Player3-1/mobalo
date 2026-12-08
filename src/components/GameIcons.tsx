import React from 'react';
import { CHAMPIONS, ITEMS, SUPERS } from '../shared/gameData.ts';
import type { AbilitySlot, ChampionId, ItemId, SuperId } from '../shared/types.ts';

export const ChampionCrestIcon: React.FC<{
  championId: ChampionId;
  className?: string;
}> = ({ championId, className = 'w-10 h-10' }) => {
  const c = CHAMPIONS[championId];
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`bg_${championId}`} cx="50%" cy="32%" r="68%">
          <stop offset="0%" stopColor={c.accentColor} stopOpacity="0.34" />
          <stop offset="38%" stopColor={c.primaryColor} stopOpacity="0.96" />
          <stop offset="100%" stopColor={c.secondaryColor} stopOpacity="1" />
        </radialGradient>
        <linearGradient id={`rim_${championId}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f0e6d2" />
          <stop offset="50%" stopColor="#c89b3c" />
          <stop offset="100%" stopColor="#785a28" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill="#07162a" />
      <circle cx="32" cy="32" r="28.5" fill={`url(#bg_${championId})`} stroke={`url(#rim_${championId})`} strokeWidth="2.6" />
      <circle cx="32" cy="32" r="24" fill="none" stroke="rgba(240,230,210,0.24)" strokeWidth="1" />

      {championId === 'wolf' && (
        <g fill={c.accentColor} stroke="#0f172a" strokeWidth="1.4" strokeLinejoin="round">
          <path d="M18 16 L24 27 L40 27 L46 16 L45 36 L32 49 L19 36 Z" fill="#94a3b8" />
          <polygon points="24,30 29,33 25,35" fill={c.accentColor} stroke="none" />
          <polygon points="40,30 35,33 39,35" fill={c.accentColor} stroke="none" />
          <path d="M27 42 L32 46 L37 42" fill="none" stroke="#ef4444" strokeWidth="2" />
        </g>
      )}
      {championId === 'blooder' && (
        <g fill={c.accentColor}>
          <path d="M32 13 C32 13, 45 27, 45 37 C45 45, 39 51, 32 51 C25 51, 19 45, 19 37 C19 27, 32 13, 32 13 Z" fill="#e11d48" />
          <path d="M26 30 L32 44 L38 30" fill="none" stroke="#fecdd3" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
      {championId === 'slime' && (
        <g>
          <path d="M16 40 C16 23, 23 16, 32 16 C41 16, 48 23, 48 40 C48 46, 42 49, 32 49 C22 49, 16 46, 16 40 Z" fill="#4ade80" stroke="#064e3b" strokeWidth="1.6" />
          <circle cx="26" cy="33" r="3" fill="#052e16" />
          <circle cx="38" cy="33" r="3" fill="#052e16" />
          <ellipse cx="26" cy="24" rx="4" ry="2" fill="#bbf7d0" opacity="0.7" />
        </g>
      )}
      {championId === 'frogy' && (
        <g>
          <circle cx="23" cy="23" r="6" fill="#a3e635" stroke="#134e4a" strokeWidth="1.5" />
          <circle cx="41" cy="23" r="6" fill="#a3e635" stroke="#134e4a" strokeWidth="1.5" />
          <circle cx="23" cy="23" r="2.5" fill="#0f172a" />
          <circle cx="41" cy="23" r="2.5" fill="#0f172a" />
          <ellipse cx="32" cy="37" rx="15" ry="11" fill="#14b8a6" stroke="#134e4a" strokeWidth="1.5" />
          <path d="M23 39 Q32 45 41 39" fill="none" stroke="#f472b6" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      )}
      {championId === 'titan' && (
        <g fill={c.accentColor} stroke="#1c1917" strokeWidth="1.6" strokeLinejoin="round">
          <path d="M18 16 L46 16 L44 37 C42 45, 32 51, 32 51 C32 51, 22 45, 20 37 Z" />
          <path d="M32 22 L32 43 M24 30 L40 30" stroke="#1c1917" strokeWidth="2.6" strokeLinecap="round" />
        </g>
      )}
      {championId === 'wizard' && (
        <g>
          <path d="M32 10 L44 36 L20 36 Z" fill="#a855f7" stroke="#e9d5ff" strokeWidth="1.4" strokeLinejoin="round" />
          <ellipse cx="32" cy="37" rx="16" ry="4" fill="#7c3aed" stroke="#e9d5ff" strokeWidth="1.2" />
          <circle cx="32" cy="46" r="5" fill="#38bdf8" />
        </g>
      )}
      {championId === 'archer' && (
        <g fill="none" stroke={c.accentColor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 14 C38 20, 38 44, 22 50" />
          <line x1="22" y1="14" x2="22" y2="50" stroke="#e0f2fe" strokeWidth="1.2" />
          <line x1="16" y1="32" x2="48" y2="32" stroke="#f8fafc" strokeWidth="2.4" />
          <polygon points="48,32 41,27 43,32 41,37" fill={c.accentColor} stroke="none" />
        </g>
      )}
    </svg>
  );
};

export const ItemArtworkIcon: React.FC<{
  itemId: ItemId;
  className?: string;
}> = ({ itemId, className = 'w-9 h-9' }) => {
  const item = ITEMS[itemId];
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect x="2" y="2" width="44" height="44" rx="8" fill="#0d1424" stroke={item.color} strokeWidth="1.8" strokeOpacity="0.85" />
      {itemId === 'broken_sword' && (
        <g strokeLinejoin="round">
          <path d="M31 12 L35 16 L24 27 L20 23 Z" fill="#94a3b8" />
          <path d="M14 26 L22 34" stroke="#cbd5e1" strokeWidth="3" strokeLinecap="round" />
          <path d="M11 37 L18 30" stroke="#78350f" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
      {itemId === 'axe' && (
        <g strokeLinejoin="round">
          <line x1="14" y1="36" x2="32" y2="14" stroke="#92400e" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M23 14 C31 10, 38 16, 35 26 L24 22 Z" fill="#ea580c" stroke="#fed7aa" strokeWidth="1.3" />
        </g>
      )}
      {itemId === 'bloody_fist' && (
        <g>
          <rect x="15" y="18" width="18" height="16" rx="4" fill="#e11d48" stroke="#fda4af" strokeWidth="1.5" />
          <line x1="19" y1="18" x2="19" y2="25" stroke="#881337" strokeWidth="1.8" />
          <line x1="24" y1="18" x2="24" y2="25" stroke="#881337" strokeWidth="1.8" />
          <line x1="29" y1="18" x2="29" y2="25" stroke="#881337" strokeWidth="1.8" />
        </g>
      )}
      {itemId === 'vine' && (
        <g fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round">
          <path d="M14 36 C16 24, 30 28, 34 12" />
          <path d="M20 24 L13 18 M28 20 L35 23 M22 31 L29 35" stroke="#86efac" strokeWidth="1.8" />
        </g>
      )}
      {itemId === 'rage' && (
        <g>
          <path d="M24 9 C31 18, 36 23, 35 32 C34 37, 29 40, 24 40 C19 40, 14 37, 13 32 C12 23, 17 18, 24 9 Z" fill="#dc2626" />
          <path d="M24 21 L28 33 L20 33 Z" fill="#fde047" />
        </g>
      )}
      {itemId === 'broken_bow' && (
        <g fill="none" stroke="#94a3b8" strokeWidth="2.4" strokeLinecap="round">
          <path d="M18 11 C31 16, 31 32, 18 37" />
          <line x1="18" y1="11" x2="18" y2="22" stroke="#cbd5e1" strokeWidth="1.2" />
          <line x1="18" y1="27" x2="18" y2="37" stroke="#cbd5e1" strokeWidth="1.2" />
        </g>
      )}
      {itemId === 'divine_bow' && (
        <g fill="none" stroke="#facc15" strokeWidth="2.6" strokeLinecap="round">
          <path d="M17 10 C34 16, 34 32, 17 38" />
          <line x1="17" y1="10" x2="17" y2="38" stroke="#fef08a" strokeWidth="1.3" />
          <line x1="13" y1="24" x2="37" y2="24" stroke="#ffffff" strokeWidth="2" />
        </g>
      )}
      {itemId === 'double_shot' && (
        <g stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round">
          <line x1="12" y1="18" x2="34" y2="18" />
          <polygon points="36,18 30,14 30,22" fill="#38bdf8" stroke="none" />
          <line x1="12" y1="30" x2="34" y2="30" />
          <polygon points="36,30 30,26 30,34" fill="#bae6fd" stroke="none" />
        </g>
      )}
      {itemId === 'frost_hit' && (
        <g stroke="#7dd3fc" strokeWidth="2.2" strokeLinecap="round">
          <line x1="24" y1="10" x2="24" y2="38" />
          <line x1="12" y1="17" x2="36" y2="31" />
          <line x1="36" y1="17" x2="12" y2="31" />
          <circle cx="24" cy="24" r="4" fill="#e0f2fe" />
        </g>
      )}
      {itemId === 'burn_hit' && (
        <g>
          <path d="M24 10 C30 18, 35 22, 34 31 C33 36, 28 39, 24 39 C19 39, 15 36, 14 30 C14 23, 19 19, 24 10 Z" fill="#f97316" />
          <circle cx="24" cy="29" r="5" fill="#fde047" />
        </g>
      )}
      {itemId === 'health_potion' && (
        <g>
          <rect x="20" y="9" width="8" height="5" rx="1.5" fill="#cbd5e1" />
          <path d="M19 14 L29 14 L34 25 C36 31, 33 38, 24 38 C15 38, 12 31, 14 25 Z" fill="#ef4444" stroke="#fca5a5" strokeWidth="1.5" />
          <path d="M18 27 Q24 30 30 27" stroke="#fecaca" strokeWidth="1.8" fill="none" />
        </g>
      )}
      {itemId === 'thorn_armor' && (
        <g>
          <path d="M24 10 L35 15 L33 29 C31 34, 24 38, 24 38 C24 38, 17 34, 15 29 L13 15 Z" fill="#7e22ce" stroke="#d8b4fe" strokeWidth="1.5" />
          <polygon points="13,18 9,15 14,13" fill="#e9d5ff" />
          <polygon points="35,18 39,15 34,13" fill="#e9d5ff" />
          <polygon points="24,20 27,26 21,26" fill="#f3e8ff" />
        </g>
      )}
      {itemId === 'heal_armor' && (
        <g>
          <path d="M24 10 L35 15 L33 29 C31 34, 24 38, 24 38 C24 38, 17 34, 15 29 L13 15 Z" fill="#059669" stroke="#6ee7b7" strokeWidth="1.5" />
          <path d="M22 18 H26 V22 H30 V26 H26 V30 H22 V26 H18 V22 H22 Z" fill="#d1fae5" />
        </g>
      )}
      {itemId === 'steel_armor' && (
        <g>
          <path d="M24 10 L35 15 L33 29 C31 34, 24 38, 24 38 C24 38, 17 34, 15 29 L13 15 Z" fill="#64748b" stroke="#e2e8f0" strokeWidth="1.8" />
          <line x1="24" y1="12" x2="24" y2="36" stroke="#f8fafc" strokeWidth="1.6" />
        </g>
      )}
    </svg>
  );
};

export const AbilityArtworkIcon: React.FC<{
  slot: AbilitySlot;
  color: string;
  effectTag: string;
  className?: string;
}> = ({ slot, color, effectTag, className = 'w-8 h-8' }) => {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <circle cx="20" cy="20" r="16" fill={`${color}22`} stroke={color} strokeWidth="1.4" strokeOpacity="0.65" />
      {effectTag === 'shield' && (
        <path d="M20 9 L29 13 L27 24 C25 28, 20 31, 20 31 C20 31, 15 28, 13 24 L11 13 Z" fill={color} fillOpacity="0.85" />
      )}
      {effectTag === 'heal' && (
        <path d="M17 11 H23 V17 H29 V23 H23 V29 H17 V23 H11 V17 H17 Z" fill={color} />
      )}
      {effectTag === 'dash' && (
        <path d="M10 26 L22 14 L18 10 L30 10 L30 22 L26 18 L14 30 Z" fill={color} />
      )}
      {(effectTag === 'stun' || effectTag === 'buff' || effectTag === 'debuff') && (
        <g fill="none" stroke={color} strokeWidth="2">
          <circle cx="20" cy="20" r="9" />
          <circle cx="20" cy="20" r="4" fill={color} />
        </g>
      )}
      {effectTag === 'summon' && (
        <g fill={color}>
          <circle cx="20" cy="22" r="8" />
          <circle cx="17" cy="20" r="1.5" fill="#090e1a" />
          <circle cx="23" cy="20" r="1.5" fill="#090e1a" />
        </g>
      )}
      {(effectTag === 'damage' || effectTag === 'slow') && (
        <g fill={color}>
          {slot === 'R' ? (
            <path d="M20 7 L24 16 L33 20 L24 24 L20 33 L16 24 L7 20 L16 16 Z" />
          ) : (
            <path d="M11 29 L26 11 L29 14 L14 31 Z M21 11 L29 11 L29 19 Z" />
          )}
        </g>
      )}
    </svg>
  );
};

export const SuperArtworkIcon: React.FC<{
  superId: SuperId;
  className?: string;
}> = ({ superId, className = 'w-8 h-8' }) => {
  const s = SUPERS[superId];
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect x="2" y="2" width="36" height="36" rx="7" fill="#0d1424" stroke={s.color} strokeWidth="1.6" strokeOpacity="0.85" />
      {superId === 'heal' && (
        <path d="M17 10 H23 V17 H30 V23 H23 V30 H17 V23 H10 V17 H17 Z" fill={s.color} />
      )}
      {superId === 'might' && (
        <g fill={s.color}>
          <path d="M20 8 L27 19 H22 V31 H18 V19 H13 Z" />
          <path d="M11 26 L15 22 M29 26 L25 22" stroke="#fed7aa" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}
      {superId === 'shield' && (
        <path d="M20 9 L30 13 L28 24 C26 29, 20 32, 20 32 C20 32, 14 29, 12 24 L10 13 Z" fill={s.color} fillOpacity="0.88" stroke="#e0f2fe" strokeWidth="1.3" />
      )}
      {superId === 'terror' && (
        <g>
          <path d="M20 8 C20 8, 29 18, 29 24 C29 29, 25 32, 20 32 C15 32, 11 29, 11 24 C11 18, 20 8, 20 8 Z" fill={s.color} />
          <path d="M16 20 L20 27 L24 20" fill="none" stroke="#fecdd3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
      {superId === 'poison' && (
        <g>
          <circle cx="20" cy="22" r="8" fill={s.color} fillOpacity="0.9" />
          <circle cx="15" cy="14" r="2.3" fill="#bef264" />
          <circle cx="24" cy="12" r="1.8" fill="#bef264" />
          <path d="M16 23 Q20 27 24 23" fill="none" stroke="#1a2e05" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}
      {superId === 'flash' && (
        <path d="M23 8 L12 22 H19 L17 32 L28 18 H21 Z" fill={s.color} stroke="#fef9c3" strokeWidth="1" strokeLinejoin="round" />
      )}
      {superId === 'execute' && (
        <g strokeLinecap="round">
          <circle cx="20" cy="20" r="10" fill="none" stroke="#ef4444" strokeWidth="2" strokeDasharray="4 2" />
          <path d="M13 27 L27 13 M15 13 L25 27" stroke="#fca5a5" strokeWidth="2.4" />
        </g>
      )}
    </svg>
  );
};
