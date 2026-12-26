/**
 * Highlight toolbar for the live preview. It appears after the owner lets go
 * of a selection, stays still, and writes marks back into the question copy.
 */

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Question } from '@/index.js';
import {
  applyHref,
  applyMark,
  marksInRange,
  normalizePhraseHref,
  plainText,
  type DrawId,
  type DrawTime,
  type MarkAction,
  type Marks,
} from '@/logic/richText.js';
import { readCopy } from '../copyStyle.js';

type Props = {
  hostRef: RefObject<HTMLElement | null>;
  question: Question;
  onCopyChange: (path: string, next: string) => void;
};

const LOOKS: Array<{ id: 'bold' | 'italic' | 'underline' | 'accent'; title: string }> = [
  { id: 'bold', title: 'Bold' },
  { id: 'italic', title: 'Italic' },
  { id: 'underline', title: 'Underline' },
  { id: 'accent', title: 'Accent color' },
];

const DRAWS: Array<{ id: DrawId; label: string }> = [
  { id: 'sweep', label: 'Sweep' },
  { id: 'center', label: 'From center' },
  { id: 'double', label: 'Double line' },
  { id: 'marker', label: 'Marker' },
  { id: 'circle', label: 'Circle' },
  { id: 'box', label: 'Box' },
  { id: 'scribble', label: 'Scribble' },
  { id: 'jagged', label: 'Jagged' },
];

const TIMES: Array<{ id: DrawTime; label: string }> = [
  { id: 'fast', label: 'Fast' },
  { id: 'medium', label: 'Medium' },
  { id: 'slow', label: 'Slow' },
];

const TOOL_OUT_MS = 220;
const DRAW_OUT_MS = 180;

function hrefIssue(raw: string): string | null {
  const t = raw.trim();
  if (!t) return 'Enter a web address.';
  if (/^(javascript|data|vbscript|file|blob):/i.test(t)) {
    return 'That address isn’t allowed. Use https, http, email, or phone.';
  }
  if (!normalizePhraseHref(t)) return 'That doesn’t look like a web address.';
  return null;
}

function MarkGlyph({ id }: { id: (typeof LOOKS)[number]['id'] | 'draw' | 'link' | 'clear' }) {
  if (id === 'bold') return <span className="slate-style-glyph slate-style-glyph--bold">B</span>;
  if (id === 'italic')
    return <span className="slate-style-glyph slate-style-glyph--italic">I</span>;
  if (id === 'underline') {
    return (
      <span className="slate-style-glyph slate-style-glyph--underline">
        U<i />
      </span>
    );
  }
  if (id === 'accent') return <span className="slate-style-glyph slate-style-glyph--color" />;
  if (id === 'draw') {
    return (
      <span className="slate-style-glyph slate-style-glyph--draw">
        Draw
        <i />
      </span>
    );
  }
  if (id === 'link') {
    return (
      <span className="slate-style-glyph slate-style-glyph--link" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14">
          <path d="M6.6 9.4a2.6 2.6 0 0 1 0-3.7l1.8-1.8a2.6 2.6 0 1 1 3.7 3.7L11 8.7" />
          <path d="M9.4 6.6a2.6 2.6 0 0 1 0 3.7L7.6 12a2.6 2.6 0 1 1-3.7-3.7L5 7.3" />
        </svg>
      </span>
    );
  }
  return (
    <span className="slate-style-glyph slate-style-glyph--clear" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="14" height="14">
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    </span>
  );
}

function ToolButton({
  title,
  pressed,
  expanded,
  className,
  onClick,
  onHover,
  children,
}: {
  title: string;
  pressed?: boolean;
  expanded?: boolean;
  className?: string;
  onClick: () => void;
  onHover: (el: HTMLElement | null) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      aria-expanded={expanded}
      className={className}
      onClick={onClick}
      onMouseEnter={(event) => onHover(event.currentTarget)}
      onFocus={(event) => onHover(event.currentTarget)}
    >
      {children}
    </button>
  );
}

function copyNode(host: HTMLElement, node: Node): HTMLElement | null {
  const el = node instanceof Element ? node : node.parentElement;
  const copy = el?.closest<HTMLElement>('[data-slate-copy]');
  return copy && host.contains(copy) ? copy : null;
}

function offsetIn(root: HTMLElement, node: Node, offset: number): number {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  let current = walker.nextNode();
  while (current) {
    if (current === node) return total + offset;
    total += current.textContent?.length ?? 0;
    current = walker.nextNode();
  }
  return total;
}

function pointAt(root: HTMLElement, offset: number): { node: Node; offset: number } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, offset);
  let current = walker.nextNode();
  let last: Node = root;
  while (current) {
    const len = current.textContent?.length ?? 0;
    if (remaining <= len) return { node: current, offset: remaining };
    remaining -= len;
    last = current;
    current = walker.nextNode();
  }
  return { node: last, offset: last.textContent?.length ?? 0 };
}

function restoreSelection(root: HTMLElement, start: number, end: number) {
  const from = pointAt(root, Math.min(start, end));
  const to = pointAt(root, Math.max(start, end));
  const range = document.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

function fitToolbar(
  host: HTMLElement,
  box: DOMRect,
  width: number,
  height: number,
): { top: number; left: number } {
  const frame = host.getBoundingClientRect();
  const left = Math.min(
    Math.max(8, box.left - frame.left + host.scrollLeft + box.width / 2 - width / 2),
    Math.max(8, host.clientWidth - width - 8),
  );
  const below = box.bottom - frame.top + host.scrollTop + 12;
  const blocked = [...host.querySelectorAll('.slate-confirm, .slate-thanks-restart, .slate-ok-btn')];
  const blockedTop = blocked.length
    ? Math.min(...blocked.map((el) => el.getBoundingClientRect().top)) - frame.top + host.scrollTop
    : Infinity;
  const blockedBottom = blocked.length
    ? Math.max(...blocked.map((el) => el.getBoundingClientRect().bottom)) - frame.top + host.scrollTop
    : 0;
  const topbar = host.querySelector('.slate-topbar');
  const minTop = topbar
    ? topbar.getBoundingClientRect().bottom - frame.top + host.scrollTop + 8
    : 8;
  let top = below;
  if (below + height >= Math.min(blockedTop - 8, host.scrollTop + host.clientHeight - 12)) {
    top = Math.max(below, blockedBottom + 12);
  }
  top = Math.min(Math.max(minTop, top), Math.max(minTop, host.scrollHeight - height - 8));
  return { top, left };
}

export function TextStyleToolbar({ hostRef, question, onCopyChange }: Props) {
  const [toolbar, setToolbar] = useState<{ top: number; left: number } | null>(null);
  const [toolbarOut, setToolbarOut] = useState(false);
  const [drawOpen, setDrawOpen] = useState(false);
  const [drawOut, setDrawOut] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkOut, setLinkOut] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [draggingUi, setDraggingUi] = useState(false);
  const [appearKey, setAppearKey] = useState(0);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  const [active, setActive] = useState<Marks>({});
  const leaveTimer = useRef<number | null>(null);
  const drawTimer = useRef<number | null>(null);
  const linkTimer = useRef<number | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const saved = useRef<{ path: string; start: number; end: number } | null>(null);
  const holding = useRef(false);
  const selecting = useRef(false);
  const dragged = useRef(false);
  const placedFor = useRef<string | null>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const pendingBox = useRef<DOMRect | null>(null);
  const questionRef = useRef(question);
  questionRef.current = question;

  const placeToolbar = (box: DOMRect, force = false) => {
    if (dragged.current && !force) return;
    const host = hostRef.current;
    if (!host) return;
    pendingBox.current = box;
    const shell = barRef.current?.parentElement;
    const width = shell?.offsetWidth ?? barRef.current?.offsetWidth ?? 410;
    const height = shell?.offsetHeight ?? barRef.current?.offsetHeight ?? 52;
    setToolbar(fitToolbar(host, box, width, height));
  };

  const hideToolbar = () => {
    closeDraw();
    closeLink();
    setPill(null);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setToolbar(null);
      setToolbarOut(false);
      return;
    }
    setToolbarOut(true);
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => {
      setToolbar(null);
      setToolbarOut(false);
    }, TOOL_OUT_MS);
  };

  const closeDraw = () => {
    if (!drawOpen && !drawOut) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDrawOpen(false);
      setDrawOut(false);
      return;
    }
    setDrawOut(true);
    if (drawTimer.current) window.clearTimeout(drawTimer.current);
    drawTimer.current = window.setTimeout(() => {
      setDrawOpen(false);
      setDrawOut(false);
    }, DRAW_OUT_MS);
  };

  const closeLink = () => {
    setLinkError(null);
    if (!linkOpen && !linkOut) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setLinkOpen(false);
      setLinkOut(false);
      return;
    }
    setLinkOut(true);
    if (linkTimer.current) window.clearTimeout(linkTimer.current);
    linkTimer.current = window.setTimeout(() => {
      setLinkOpen(false);
      setLinkOut(false);
    }, DRAW_OUT_MS);
  };

  const refreshSelection = () => {
    if (holding.current || selecting.current) return;
    const host = hostRef.current;
    if (!host) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const node = copyNode(host, range.commonAncestorContainer);
    if (!node) return;
    const path = node.dataset.slateCopy;
    if (!path) return;
    const stored = readCopy(questionRef.current, path);
    if (stored == null) return;
    if (node.textContent !== plainText(stored)) return;
    const start = offsetIn(node, range.startContainer, range.startOffset);
    const end = offsetIn(node, range.endContainer, range.endOffset);
    if (start === end) return;
    const key = `${path}:${start}:${end}`;
    saved.current = { path, start, end };
    setActive(marksInRange(stored, start, end));
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current);
    setToolbarOut(false);
    if (placedFor.current === key) return;
    dragged.current = false;
    placedFor.current = key;
    setAppearKey((n) => n + 1);
    placeToolbar(range.getBoundingClientRect(), true);
  };

  const keepHighlight = () => {
    const host = hostRef.current;
    const range = saved.current;
    if (!host || !range) return;
    const node = host.querySelector<HTMLElement>(`[data-slate-copy="${CSS.escape(range.path)}"]`);
    if (!node) return;
    restoreSelection(node, range.start, range.end);
    const sel = window.getSelection();
    if (!dragged.current && sel && sel.rangeCount > 0) {
      placeToolbar(sel.getRangeAt(0).getBoundingClientRect());
    }
  };

  const clampToolbar = (top: number, left: number) => {
    const host = hostRef.current;
    if (!host) return { top, left };
    const shell = barRef.current?.parentElement;
    const width = shell?.offsetWidth ?? barRef.current?.offsetWidth ?? 410;
    const height = shell?.offsetHeight ?? barRef.current?.offsetHeight ?? 52;
    return {
      top: Math.min(Math.max(8, top), Math.max(8, host.scrollHeight - height - 8)),
      left: Math.min(Math.max(8, left), Math.max(8, host.clientWidth - width - 8)),
    };
  };

  const movePill = (el: HTMLElement | null) => {
    const bar = barRef.current;
    if (!el || !bar) {
      setPill(null);
      return;
    }
    const box = bar.getBoundingClientRect();
    const btn = el.getBoundingClientRect();
    setPill({ x: btn.left - box.left, w: btn.width });
  };

  const paintStyle = (mark: MarkAction) => {
    const range = saved.current;
    if (!range) return;
    const stored = readCopy(questionRef.current, range.path);
    if (stored == null) return;
    holding.current = true;
    onCopyChange(range.path, applyMark(stored, range.start, range.end, mark));
    window.requestAnimationFrame(() => {
      keepHighlight();
      holding.current = false;
    });
  };

  const paintHref = (href: string | null) => {
    const range = saved.current;
    if (!range) return;
    const stored = readCopy(questionRef.current, range.path);
    if (stored == null) return;
    holding.current = true;
    onCopyChange(range.path, applyHref(stored, range.start, range.end, href));
    window.requestAnimationFrame(() => {
      keepHighlight();
      holding.current = false;
    });
  };

  const applyLink = () => {
    const issue = hrefIssue(linkDraft);
    if (issue) {
      setLinkError(issue);
      return;
    }
    paintHref(linkDraft);
    closeLink();
  };

  const hideRef = useRef(hideToolbar);
  const refreshRef = useRef(refreshSelection);
  hideRef.current = hideToolbar;
  refreshRef.current = refreshSelection;

  useLayoutEffect(() => {
    if (!toolbar || dragged.current || !pendingBox.current) return;
    const host = hostRef.current;
    const bar = barRef.current;
    const box = pendingBox.current;
    if (!host || !bar) return;
    const shell = bar.parentElement;
    const width = shell?.offsetWidth ?? bar.offsetWidth;
    const height = shell?.offsetHeight ?? bar.offsetHeight;
    const next = fitToolbar(host, box, width, height);
    setToolbar((cur) => {
      if (!cur) return cur;
      if (Math.abs(cur.top - next.top) < 0.5 && Math.abs(cur.left - next.left) < 0.5) return cur;
      return next;
    });
  }, [appearKey, drawOpen, drawOut, linkOpen, linkOut, linkError, toolbar, hostRef]);

  useEffect(() => {
    const onSel = () => refreshRef.current();
    const onPointerDown = (event: PointerEvent) => {
      const node = event.target;
      if (!(node instanceof Node)) return;
      if (node instanceof Element && node.closest('.slate-style-float')) return;
      const host = hostRef.current;
      if (host && copyNode(host, node)) {
        selecting.current = true;
        placedFor.current = null;
        hideRef.current();
        return;
      }
      saved.current = null;
      dragged.current = false;
      placedFor.current = null;
      selecting.current = false;
      hideRef.current();
    };
    const onPointerUp = () => {
      if (!selecting.current) return;
      selecting.current = false;
      refreshRef.current();
    };
    document.addEventListener('selectionchange', onSel);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointerup', onPointerUp);
    return () => {
      document.removeEventListener('selectionchange', onSel);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerUp);
    };
  }, [hostRef]);

  useEffect(() => {
    if (!saved.current) return;
    const id = window.requestAnimationFrame(() => keepHighlight());
    return () => window.cancelAnimationFrame(id);
    // Restore the highlight after the preview repaints the new marks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question]);

  useEffect(() => {
    const range = saved.current;
    if (!range) return;
    const stored = readCopy(question, range.path);
    if (stored == null) return;
    setActive(marksInRange(stored, range.start, range.end));
  }, [question]);

  useLayoutEffect(() => {
    if (!linkOpen || linkOut) return;
    linkInput.current?.focus();
    linkInput.current?.select();
  }, [linkOpen, linkOut]);

  if (!toolbar) return null;

  return (
    <div
      className={`slate-style-float${toolbarOut ? ' slate-style-float--out' : ''}${draggingUi ? ' slate-style-float--drag' : ''}`}
      style={{ top: toolbar.top, left: toolbar.left }}
      onMouseDown={(event: MouseEvent) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) event.preventDefault();
        holding.current = true;
      }}
      onMouseUp={() => {
        keepHighlight();
        holding.current = false;
      }}
    >
      <div key={appearKey} className="slate-style-shell">
        <div
          className="slate-style-toolbar"
          role="toolbar"
          aria-label="Text style"
          ref={barRef}
          onMouseLeave={() => setPill(null)}
        >
          <button
            type="button"
            className="slate-style-grip"
            aria-label="Move toolbar"
            title="Move toolbar"
            onMouseEnter={(event) => movePill(event.currentTarget)}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              holding.current = true;
              setDraggingUi(true);
              const host = hostRef.current;
              if (!host || !toolbar) return;
              const frame = host.getBoundingClientRect();
              drag.current = {
                dx: event.clientX - frame.left + host.scrollLeft - toolbar.left,
                dy: event.clientY - frame.top + host.scrollTop - toolbar.top,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!drag.current) return;
              const host = hostRef.current;
              if (!host) return;
              const frame = host.getBoundingClientRect();
              dragged.current = true;
              setToolbar(
                clampToolbar(
                  event.clientY - frame.top + host.scrollTop - drag.current.dy,
                  event.clientX - frame.left + host.scrollLeft - drag.current.dx,
                ),
              );
            }}
            onPointerUp={(event) => {
              drag.current = null;
              setDraggingUi(false);
              keepHighlight();
              holding.current = false;
              event.currentTarget.releasePointerCapture(event.pointerId);
            }}
          >
            <span className="slate-style-grip-dots" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </button>
          <span className="slate-style-sep" />
          {LOOKS.slice(0, 3).map((look) => (
            <ToolButton
              key={look.id}
              title={look.title}
              pressed={Boolean(active[look.id])}
              onClick={() => paintStyle(look.id)}
              onHover={movePill}
            >
              <MarkGlyph id={look.id} />
            </ToolButton>
          ))}
          <ToolButton
            title="Animated underline"
            expanded={drawOpen && !drawOut}
            pressed={Boolean(active.draw)}
            className="slate-style-draw"
            onClick={() => {
              closeLink();
              if (drawOpen && !drawOut) closeDraw();
              else {
                if (drawTimer.current) window.clearTimeout(drawTimer.current);
                setDrawOut(false);
                setDrawOpen(true);
              }
            }}
            onHover={movePill}
          >
            <MarkGlyph id="draw" />
          </ToolButton>
          {LOOKS.slice(3).map((look) => (
            <ToolButton
              key={look.id}
              title={look.title}
              pressed={Boolean(active[look.id])}
              onClick={() => paintStyle(look.id)}
              onHover={movePill}
            >
              <MarkGlyph id={look.id} />
            </ToolButton>
          ))}
          <ToolButton
            title="Link"
            expanded={linkOpen && !linkOut}
            pressed={Boolean(active.href)}
            onClick={() => {
              closeDraw();
              if (linkOpen && !linkOut) closeLink();
              else {
                if (linkTimer.current) window.clearTimeout(linkTimer.current);
                setLinkOut(false);
                setLinkError(null);
                setLinkDraft(active.href ?? '');
                setLinkOpen(true);
              }
            }}
            onHover={movePill}
          >
            <MarkGlyph id="link" />
          </ToolButton>
          <span className="slate-style-sep" />
          <ToolButton title="Clear" onClick={() => paintStyle('clear')} onHover={movePill}>
            <MarkGlyph id="clear" />
          </ToolButton>
          {pill ? (
            <span
              className="slate-style-pill"
              style={{ transform: `translateX(${pill.x}px)`, width: pill.w }}
            />
          ) : null}
        </div>
        {drawOpen ? (
          <div
            className={`slate-style-menu${drawOut ? ' slate-style-menu--out' : ''}`}
            role="menu"
            aria-label="Draw styles"
          >
            {DRAWS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                aria-pressed={active.draw === item.id}
                onClick={() => {
                  paintStyle(item.id);
                  closeDraw();
                }}
              >
                <span className={`slate-style-preview slate-style-preview--${item.id}`} />
                {item.label}
              </button>
            ))}
            <span className="slate-style-sep" />
            {TIMES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                aria-pressed={(active.time ?? 'medium') === item.id}
                onClick={() => paintStyle(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
        {linkOpen ? (
          <form
            className={`slate-style-link${linkOut ? ' slate-style-link--out' : ''}`}
            onSubmit={(event) => {
              event.preventDefault();
              applyLink();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closeLink();
                keepHighlight();
              }
            }}
          >
            <input
              ref={linkInput}
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              aria-label="Link address"
              placeholder="https://"
              value={linkDraft}
              onChange={(event) => {
                setLinkDraft(event.target.value);
                if (linkError) setLinkError(null);
              }}
            />
            <button type="submit">Apply</button>
            {active.href ? (
              <button
                type="button"
                onClick={() => {
                  paintHref(null);
                  closeLink();
                }}
              >
                Remove
              </button>
            ) : null}
            {linkError ? (
              <p className="slate-style-link-err" role="alert">
                {linkError}
              </p>
            ) : null}
          </form>
        ) : null}
      </div>
    </div>
  );
}
