'use client';

import type { TreeNode } from '@family/shared';
import Link from 'next/link';
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { initials, photoUrl } from '@/components/person';
import { generationLabel, memberLabel } from '@/lib/labels';
import { t } from '@/lib/text';
import { CARD, type PlacedCard, type TreeLayout } from './layout';

const LIMITS = { min: 0.08, max: 2.2 };
const READABLE = 0.85;

interface View {
  x: number;
  y: number;
  scale: number;
}

interface Props {
  layout: TreeLayout;
  /** Centres on this person whenever `at` changes. */
  focus: { id: string; at: number } | null;
  matches: ((person: TreeNode) => boolean) | null;
  onToggle: (hostId: string) => void;
  onGoTo: (id: string) => void;
}

export function TreeCanvas({ layout, focus, matches, onToggle, onGoTo }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ x: 0, y: 0, scale: 1 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const travelled = useRef(0);
  const pending = useRef(0);
  // Only the cards near the visible area are on the page. This is that area, in tree units.
  const [area, setArea] = useState({ left: 0, top: 0, right: 0, bottom: 0, small: false });

  const refreshArea = useCallback(() => {
    const box = frame.current;
    if (!box) return;
    const { x, y, scale } = view.current;
    const margin = 300 / scale;
    setArea({
      left: -x / scale - margin,
      top: -y / scale - margin,
      right: (box.clientWidth - x) / scale + margin,
      bottom: (box.clientHeight - y) / scale + margin,
      small: scale < 0.4,
    });
  }, []);

  /** Moves the drawing straight away, and redraws the list of cards at most once per frame. */
  const show = useCallback(
    (next: View) => {
      view.current = next;
      if (stage.current) stage.current.style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
      if (!pending.current) {
        pending.current = requestAnimationFrame(() => {
          pending.current = 0;
          refreshArea();
        });
      }
    },
    [refreshArea],
  );

  const zoomAt = useCallback(
    (factor: number, px: number, py: number) => {
      const { x, y, scale } = view.current;
      const next = Math.min(LIMITS.max, Math.max(LIMITS.min, scale * factor));
      show({ scale: next, x: px - ((px - x) * next) / scale, y: py - ((py - y) * next) / scale });
    },
    [show],
  );

  const fit = useCallback(() => {
    const box = frame.current!;
    const scale = Math.max(LIMITS.min, Math.min(1, box.clientWidth / layout.width, box.clientHeight / layout.height));
    show({ scale, x: (box.clientWidth - layout.width * scale) / 2, y: Math.max(0, (box.clientHeight - layout.height * scale) / 2) });
  }, [layout, show]);

  /** Opens at a size people can read, with the oldest generation at the top. */
  const open = useCallback(() => {
    fit();
    const { scale } = view.current;
    if (scale >= READABLE) return;
    const top = Math.min(...layout.cards.map((card) => card.y));
    const oldest = layout.cards.filter((card) => card.y === top).map((card) => card.x);
    const middle = (Math.min(...oldest) + Math.max(...oldest) + CARD.width) / 2;
    show({ scale: READABLE, x: frame.current!.clientWidth / 2 - middle * READABLE, y: 24 - top * READABLE });
  }, [fit, layout, show]);

  const zoomMiddle = (factor: number) => zoomAt(factor, frame.current!.clientWidth / 2, frame.current!.clientHeight / 2);

  // Keep the page from scrolling when the wheel turns over the tree.
  useEffect(() => {
    const box = frame.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = box.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015)), event.clientX - rect.left, event.clientY - rect.top);
    };
    box.addEventListener('wheel', wheel, { passive: false });
    const resize = new ResizeObserver(refreshArea);
    resize.observe(box);
    return () => {
      box.removeEventListener('wheel', wheel);
      resize.disconnect();
    };
  }, [zoomAt, refreshArea]);

  // Opening or closing one household keeps that person still. Any larger change starts from the top.
  const drawn = useRef<TreeLayout | null>(null);
  const toggled = useRef<string | null>(null);
  useLayoutEffect(() => {
    const before = drawn.current;
    if (before === layout) return;
    drawn.current = layout;
    const find = (from: TreeLayout | null) => from?.cards.find((card) => card.key === toggled.current);
    const [was, now] = [find(before), find(layout)];
    toggled.current = null;
    if (!was || !now) return open();
    const { x, y, scale } = view.current;
    show({ scale, x: x + (was.x - now.x) * scale, y: y + (was.y - now.y) * scale });
  }, [layout, open, show]);

  const focusCard = focus && (layout.cards.find((card) => card.person.id === focus.id && !card.elsewhere) ?? null);
  const focusedAt = useRef(0);
  useLayoutEffect(() => {
    if (!focus || !focusCard || focusedAt.current === focus.at) return;
    focusedAt.current = focus.at;
    const box = frame.current!;
    const scale = Math.max(0.85, Math.min(1.2, view.current.scale));
    show({
      scale,
      x: box.clientWidth / 2 - (focusCard.x + CARD.width / 2) * scale,
      y: box.clientHeight / 2 - (focusCard.y + CARD.height / 2) * scale,
    });
  }, [focus, focusCard, show]);

  const down = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    if (pointers.current.size === 0) travelled.current = 0;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };
  const move = (event: ReactPointerEvent) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const now = { x: event.clientX, y: event.clientY };
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, now);
    travelled.current += Math.hypot(now.x - before.x, now.y - before.y);
    if (travelled.current > 6 && !frame.current!.hasPointerCapture(event.pointerId)) {
      frame.current!.setPointerCapture(event.pointerId);
    }
    if (!other) {
      show({ ...view.current, x: view.current.x + now.x - before.x, y: view.current.y + now.y - before.y });
      return;
    }
    // Two fingers: zoom around the point between them, and follow it as it moves.
    const rect = frame.current!.getBoundingClientRect();
    const spread = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y));
    show({ ...view.current, x: view.current.x + (now.x - before.x) / 2, y: view.current.y + (now.y - before.y) / 2 });
    zoomAt(spread, (now.x + other.x) / 2 - rect.left, (now.y + other.y) / 2 - rect.top);
  };
  const up = (event: ReactPointerEvent) => pointers.current.delete(event.pointerId);

  const { solid, dashed, marriages, ended } = useMemo(() => {
    const path = (marriage: boolean, isDashed: boolean) =>
      layout.lines
        .filter((line) => line.marriage === marriage && line.dashed === isDashed)
        .map((line) => `M${line.points.map(([x, y]) => `${x} ${y}`).join('L')}`)
        .join('');
    return { solid: path(false, false), dashed: path(false, true), marriages: path(true, false), ended: path(true, true) };
  }, [layout]);

  const cards = layout.cards.filter(
    (card) =>
      card.x + CARD.width > area.left && card.x < area.right && card.y + CARD.height > area.top && card.y < area.bottom,
  );

  return (
    <div className="relative h-full w-full">
      <div
        ref={frame}
        className="h-full w-full cursor-grab touch-none overflow-hidden bg-page active:cursor-grabbing"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={up}
        // A drag that ends on a card must not open it.
        onClickCapture={(event) => {
          if (travelled.current > 6) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onDragStart={(event) => event.preventDefault()}
      >
        <div ref={stage} className="relative origin-top-left" style={{ width: layout.width, height: layout.height }}>
          <svg width={layout.width} height={layout.height} className="pointer-events-none absolute inset-0" fill="none" stroke="#7b8a81" strokeWidth="1.5" aria-hidden>
            <path d={solid} />
            <path d={dashed} strokeDasharray="6 5" />
            <path d={marriages} strokeWidth="4" />
            <path d={ended} strokeWidth="3" strokeDasharray="3 4" />
          </svg>
          {cards.map((card) => (
            <TreeCard
              key={card.key}
              card={card}
              small={area.small}
              faded={matches !== null && !matches(card.person)}
              focused={focus?.id === card.person.id}
              onToggle={(hostId) => {
                toggled.current = hostId;
                onToggle(hostId);
              }}
              onGoTo={onGoTo}
            />
          ))}
        </div>
      </div>
      <div className="no-print absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-lg border border-line bg-card shadow-sm">
        <button type="button" className="size-12 text-2xl font-semibold hover:bg-brand-tint" aria-label={t('Zoom in')} onClick={() => zoomMiddle(1.35)}>
          +
        </button>
        <button type="button" className="size-12 border-y border-line text-2xl font-semibold hover:bg-brand-tint" aria-label={t('Zoom out')} onClick={() => zoomMiddle(1 / 1.35)}>
          −
        </button>
        <button type="button" className="size-12 text-sm font-semibold hover:bg-brand-tint" onClick={fit}>
          {t('Fit')}
        </button>
      </div>
    </div>
  );
}

function TreeCard({
  card,
  small,
  faded,
  focused,
  onToggle,
  onGoTo,
}: {
  card: PlacedCard;
  small: boolean;
  faded: boolean;
  focused: boolean;
  onToggle: (hostId: string) => void;
  onGoTo: (id: string) => void;
}) {
  const { person, toggle } = card;
  const look = [
    person.isDeceased ? 'bg-[#e8ebe8]' : 'bg-white',
    person.memberNo ? 'border-brand' : 'border-dashed border-[#7b8a81]',
    focused ? 'ring-4 ring-[#e0a030]' : '',
  ].join(' ');
  const inside = (
    <>
      <span className="flex items-center gap-2">
        {person.photoFileId && !small ? (
          <img src={photoUrl(person.photoFileId)} alt="" draggable={false} loading="lazy" className={`size-9 shrink-0 rounded-full object-cover ${person.isDeceased ? 'grayscale' : ''}`} />
        ) : (
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-tint text-[13px] font-bold text-brand-dark">
            {initials(person.fullName)}
          </span>
        )}
        <span className="line-clamp-2 text-[13px] leading-4 font-semibold">{person.fullName}</span>
      </span>
      <span className="mt-1 block truncate text-[11px] leading-[14px] text-soft">
        {generationLabel(person)} · {memberLabel(person)}
      </span>
      <span className="block truncate text-[11px] leading-[14px] font-semibold text-soft">
        {[person.isDeceased && t('Deceased'), card.elsewhere && t('Go to their own place')].filter(Boolean).join(' · ')}
      </span>
    </>
  );
  const box = `block h-full w-full overflow-hidden rounded-[10px] border-[1.5px] px-2 pt-1.5 text-left select-none ${look}`;
  return (
    <div
      className={`absolute ${faded ? 'opacity-25' : ''}`}
      style={{ left: card.x, top: card.y, width: CARD.width, height: CARD.height }}
    >
      {card.elsewhere ? (
        <button type="button" className={box} onClick={() => onGoTo(person.id)}>
          {inside}
        </button>
      ) : (
        <Link href={`/people/${person.id}`} prefetch={false} draggable={false} className={box}>
          {inside}
        </Link>
      )}
      {toggle && (
        <button
          type="button"
          onClick={() => onToggle(card.key)}
          aria-expanded={toggle.open}
          aria-label={
            toggle.open
              ? t('Hide the family below {name}', { name: person.fullName })
              : t('Show {n} people below {name}', { n: toggle.count, name: person.fullName })
          }
          // The invisible edge makes it easier to tap.
          className="absolute -bottom-3.5 left-1/2 h-7 min-w-9 -translate-x-1/2 rounded-full border border-brand bg-brand-tint px-2 text-[13px] font-bold text-brand-dark after:absolute after:-inset-2 after:content-['']"
        >
          {toggle.open ? '−' : `+${toggle.count}`}
        </button>
      )}
    </div>
  );
}
