import React, { useState } from 'react';
import { Coins, X } from 'lucide-react';
import { CHAMPIONS, ITEMS, ITEM_LIST } from '../shared/gameData.ts';
import type { ChampionState, ItemDefinition, ItemId } from '../shared/types.ts';
import { ItemArtworkIcon } from './GameIcons.tsx';

interface ShopModalProps {
  self: ChampionState;
  atBase: boolean;
  onBuy: (itemId: ItemId) => void;
  onSell: (slotIndex: number) => void;
  onSwap: (fromSlot: number, toSlot: number) => void;
  onClose: () => void;
}

type CategoryFilter = 'Tümü' | ItemDefinition['category'];

const CATEGORIES: CategoryFilter[] = ['Tümü', 'Yakın Menzil', 'Uzak Menzil', 'Herkese Açık'];

export const ShopModal: React.FC<ShopModalProps> = ({ self, atBase, onBuy, onSell, onSwap, onClose }) => {
  const [filter, setFilter] = useState<CategoryFilter>('Tümü');
  const [dragFrom, setDragFrom] = useState<number | null>(null);

  const champDef = CHAMPIONS[self.championId];
  const filtered = filter === 'Tümü' ? ITEM_LIST : ITEM_LIST.filter((it) => it.category === filter);
  const hasEmptySlot = self.items.some((s) => s === null);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-4xl hextech-panel rounded-xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#785a28]/50 bg-[#0d1424]">
          <div className="flex items-center gap-4">
            <h2 className="font-display text-xl font-bold text-[#f0e6d2] tracking-wide">
              Mobalo Eşya Dükkanı
            </h2>
            <span className="text-xs text-slate-400">
              {champDef.name} ({champDef.attackType === 'melee' ? 'Yakın' : champDef.attackType === 'ranged' ? 'Uzak' : 'Yakın/Uzak'})
            </span>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5 text-[#f6c453] font-mono-nums font-bold text-base">
              <Coins className="w-4 h-4" />
              <span>{self.gold} Altın</span>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Dükkanı Kapat"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 px-6 py-3 border-b border-slate-800/90 bg-[#090e1a] overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setFilter(cat)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === cat
                  ? 'bg-[#c89b3c] text-slate-950 shadow'
                  : 'bg-[#101829] text-slate-300 border border-slate-800 hover:border-[#785a28]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Items Grid */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-3.5 flex-1">
          {filtered.map((item) => {
            const canAfford = self.gold >= item.cost;
            const rangeAllowed =
              item.restriction === 'all' ||
              champDef.attackType === 'hybrid' ||
              item.restriction === champDef.attackType;
            const conflictOwned = item.exclusiveWith ? self.items.includes(item.exclusiveWith) : false;
            const maxAllowed = item.maxCount ?? 1;
            const ownedCount = self.items.reduce(
              (acc, x, i) => (x === item.id ? acc + (self.itemCounts[i] || 1) : acc),
              0,
            );
            const maxReached = ownedCount >= maxAllowed;
            const canStackExisting =
              item.id === 'health_potion' &&
              self.items.some((x, i) => x === 'health_potion' && (self.itemCounts[i] || 1) < 5);
            const hasSpace = hasEmptySlot || canStackExisting;

            const canBuy = atBase && canAfford && hasSpace && rangeAllowed && !conflictOwned && !maxReached;

            let buttonLabel = 'Satın Al';
            if (!atBase) buttonLabel = 'Sadece Base';
            else if (!rangeAllowed) buttonLabel = 'Menzil Uyumsuz';
            else if (conflictOwned) buttonLabel = 'Çakışan Eşya';
            else if (maxReached) buttonLabel = maxAllowed === 1 ? 'Zaten Var' : `Maks ${maxAllowed}`;
            else if (!hasSpace) buttonLabel = 'Çanta Dolu';
            else if (!canAfford) buttonLabel = 'Yetersiz Altın';

            return (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-4 p-4 rounded-lg hextech-slot transition-colors ${
                  rangeAllowed && !conflictOwned ? 'hover:border-[#c89b3c]' : 'opacity-65'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <ItemArtworkIcon itemId={item.id} className="w-12 h-12 shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-[#f5eedc] truncate">{item.name}</span>
                      <span className="text-[11px] text-slate-400">· {item.category}</span>
                      {ownedCount > 0 && (
                        <span className="text-[10px] font-mono-nums font-semibold text-emerald-400">
                          ({ownedCount}/{maxAllowed})
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 mt-1 leading-relaxed">{item.summary}</p>
                    {item.active && (
                      <p className="text-[11px] text-[#f6c453] mt-1">
                        Aktif — {item.active.name}: {item.active.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-end gap-2 shrink-0">
                  <span className={`font-mono-nums text-sm font-bold ${canAfford ? 'text-[#f6c453]' : 'text-rose-400'}`}>
                    {item.cost} G
                  </span>
                  <button
                    disabled={!canBuy}
                    onClick={() => onBuy(item.id)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      canBuy
                        ? 'bg-[#c89b3c] hover:bg-[#dfb04d] text-slate-950 cursor-pointer'
                        : 'bg-slate-800/80 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {buttonLabel}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Owned Inventory Strip */}
        <div className="px-6 py-4 border-t border-[#785a28]/50 bg-[#0d1424] flex items-center justify-between gap-4">
          <div className="text-xs text-slate-400">
            Çanta ({self.items.filter(Boolean).length}/6) · Satmak için tıkla (%70 iade) · Sıralamak için sürükle
          </div>
          <div className="flex items-center gap-2">
            {self.items.map((itemId, idx) => {
              const item = itemId ? ITEMS[itemId] : null;
              const count = self.itemCounts[idx] || 0;
              return (
                <button
                  key={idx}
                  disabled={!item}
                  draggable={Boolean(item)}
                  onDragStart={(e) => {
                    setDragFrom(idx);
                    e.dataTransfer.setData('text/plain', String(idx));
                  }}
                  onDragOver={(e) => {
                    if (dragFrom !== null) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const raw = e.dataTransfer.getData('text/plain');
                    const from = dragFrom ?? Number(raw);
                    setDragFrom(null);
                    if (Number.isInteger(from) && from >= 0 && from < 6 && from !== idx) {
                      onSwap(from, idx);
                    }
                  }}
                  onDragEnd={() => setDragFrom(null)}
                  onClick={() => item && onSell(idx)}
                  title={
                    item
                      ? `${item.name}${count > 1 ? ` (x${count})` : ''} — ${
                          count > 1 ? '1 adet sat' : 'Sat'
                        } (+${Math.round(item.cost * 0.7)} Altın)`
                      : 'Boş Yuva'
                  }
                  className={`relative w-12 h-12 rounded-lg flex items-center justify-center transition-colors ${
                    item
                      ? 'hover:ring-1 hover:ring-rose-400 cursor-pointer'
                      : 'hextech-slot text-slate-600 text-xs font-mono-nums'
                  } ${dragFrom !== null && dragFrom !== idx ? 'ring-1 ring-[#f6c453]/40' : ''}`}
                >
                  {item && itemId ? (
                    <>
                      <ItemArtworkIcon itemId={itemId} className="w-12 h-12" />
                      {count > 1 && (
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-[#090e1a]/90 border border-[#f6c453]/70 text-[10px] font-mono-nums font-bold text-[#f6c453]">
                          {count}x
                        </span>
                      )}
                    </>
                  ) : (
                    <span>{idx + 1}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
