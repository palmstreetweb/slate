/**
 * Left-rail outline (Typeform's left sidebar). Lists every question with
 * type icon + index + truncated title. Click selects. Welcome / Thanks
 * are pinned and can't be duplicated. Form name and settings (theme,
 * mode, brand) live at the top and bottom of this rail.
 */

import {
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  type PointerEvent,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { lockBodyScroll } from '../lockBodyScroll.js';
import type { FormSound, QuestionType, Schema, ThemeMode, ThemeName } from '@/index.js';
import { FORM_SOUND_OPTIONS, resolveFormSound } from '@/utils/formSounds.js';
import { safeLogoSrc } from '@/utils/brandLogo.js';
import { plainText } from '@/logic/richText.js';
import { ADDABLE_TYPES } from '../questionTypeMeta.js';
import { FORM_NAME_MAX } from '../formName.js';
import { TypeIcon } from './TypeIcon.js';
import { useOutlineDrag } from '../hooks/useOutlineDrag.js';
import { SlateSelect } from './SlateSelect.js';

const THEMES: ReadonlyArray<{ value: ThemeName; label: string }> = [
  { value: 'classic', label: 'Classic' },
  { value: 'editorial', label: 'Editorial' },
  { value: 'swiss', label: 'Swiss' },
  { value: 'midnight', label: 'Midnight' },
  { value: 'sunset', label: 'Sunset' },
  { value: 'terminal', label: 'Terminal' },
  { value: 'forest', label: 'Forest' },
  { value: 'mono', label: 'Mono' },
  { value: 'constellation', label: 'Constellation' },
  { value: 'bloom', label: 'Bloom' },
  { value: 'riso', label: 'Riso' },
  { value: 'memphis', label: 'Memphis' },
];

const MODES: ReadonlyArray<{ value: ThemeMode; label: string }> = [
  { value: 'toggle', label: 'Toggle (Let User Pick)' },
  { value: 'auto', label: 'Auto (Follow OS)' },
  { value: 'light', label: 'Force Light' },
  { value: 'dark', label: 'Force Dark' },
];

type Props = {
  schema: Schema;
  selectedId: string;
  onSelect: (id: string) => void;
  onAddQuestion: (type: QuestionType) => void;
  onReorder: (id: string, dir: 'up' | 'down') => void;
  /** Drag-and-drop — move a question to an absolute index. */
  onMove: (id: string, toIndex: number) => void;
  onDuplicate: (id: string) => void;
  onBulkDelete: (ids: string[]) => void | Promise<boolean>;
  // Form-level controls
  name: string;
  onNameChange: (v: string) => void;
  onBrandChange: (v: string) => void;
  /** Raw input for `schema.brand.logo`; the caller drops the key when blank. */
  onLogoChange: (v: string) => void;
  onThemeChange: (v: ThemeName) => void;
  onThemeModeChange: (v: ThemeMode) => void;
  onSoundChange: (v: FormSound) => void;
  /** Phone layout (ADR-062): the add palette is a bottom sheet, and a touch
   *  on a row scrolls the list — only the grip starts a drag. */
  phone?: boolean;
};

export function Outline({
  schema,
  selectedId,
  onSelect,
  onAddQuestion,
  onReorder,
  onMove,
  onDuplicate,
  onBulkDelete,
  name,
  onNameChange,
  onBrandChange,
  onLogoChange,
  onThemeChange,
  onThemeModeChange,
  onSoundChange,
  phone = false,
}: Props) {
  const [addOpen, setAddOpen] = useState(false);
  const [addPlacement, setAddPlacement] = useState<'below' | 'above'>('below');
  const [openAddGroups, setOpenAddGroups] = useState<Set<string>>(() => new Set(['Inputs']));
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const addAnchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());

  const {
    listRef,
    wrapRef,
    ghostElRef,
    draggingId,
    dragActive,
    phase,
    lineY,
    lineAnimated,
    showDropLine,
    ghost,
    isSettling,
    landedId,
    didDragRef,
    beginPointerDrag,
    beginTouchHold,
  } = useOutlineDrag(schema.questions, onMove);

  const toggleChecked = (id: string) => {
    setChecked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setChecked(new Set());
  };

  const ghostQuestion =
    draggingId !== null ? schema.questions.find((q) => q.id === draggingId) : undefined;
  const ghostIndex =
    ghostQuestion !== undefined ? schema.questions.findIndex((q) => q.id === draggingId) : -1;
  const ghostTitle =
    ghostQuestion && typeof ghostQuestion.title === 'string'
      ? plainText(ghostQuestion.title)
      : '(dynamic title)';

  const showDragChrome = dragActive || isSettling;

  const logoValue = schema.brand.logo ?? '';
  // Same check the engine runs before rendering, so the hint never lies.
  const logoRejected = logoValue.trim() !== '' && safeLogoSrc(logoValue) === null;

  const portalRoot =
    addAnchorRef.current?.closest('[data-slate-forms][data-theme-name="slate"]') ?? document.body;

  const addGroups = Array.from(new Set(ADDABLE_TYPES.map((t) => t.group)));

  const repositionPopover = () => {
    const anchor = addAnchorRef.current;
    const popover = popoverRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const edge = 8;
    const gap = 6;
    const width = Math.max(rect.width, 280);
    const left = Math.min(Math.max(edge, rect.left), window.innerWidth - width - edge);
    // Use the real free space under/above the + Add control — no artificial 420px cap
    // that forced scrolling while empty sidebar sat unused.
    const spaceBelow = window.innerHeight - rect.bottom - gap - edge;
    const spaceAbove = rect.top - gap - edge;
    const naturalHeight = popover?.scrollHeight ?? 320;
    const openUp = spaceBelow < Math.min(naturalHeight, 280) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, openUp ? spaceAbove : spaceBelow);
    const height = Math.min(naturalHeight, maxHeight);
    const top = openUp ? Math.max(edge, rect.top - gap - height) : rect.bottom + gap;
    setAddPlacement(openUp ? 'above' : 'below');
    setPopoverStyle({
      position: 'fixed',
      top,
      left,
      width,
      maxHeight,
      visibility: 'visible',
    });
  };

  const toggleAddGroup = (group: string) => {
    setOpenAddGroups((cur) => {
      const next = new Set(cur);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  };

  useEffect(() => {
    if (!addOpen || !phone) return;
    return lockBodyScroll();
  }, [addOpen, phone]);

  useLayoutEffect(() => {
    if (!addOpen) return;
    setOpenAddGroups(new Set(['Screens', 'Inputs']));
    repositionPopover();
  }, [addOpen]);

  useLayoutEffect(() => {
    if (!addOpen) return;
    repositionPopover();
  }, [addOpen, openAddGroups]);

  useEffect(() => {
    if (!addOpen) return;

    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (addAnchorRef.current?.contains(t) || popoverRef.current?.contains(t)) return;
      setAddOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddOpen(false);
    };
    const onReposition = () => repositionPopover();

    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);

    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [addOpen]);

  const addPalette = (
    <div
      ref={popoverRef}
      className={
        phone
          ? 'slate-popover slate-popover--sheet slate-m-sheet'
          : `slate-popover slate-popover--portal slate-popover--${addPlacement}`
      }
      style={phone ? undefined : popoverStyle}
      role="dialog"
      aria-label="Add question"
    >
      {phone ? <span className="slate-m-sheet-grip" aria-hidden="true" /> : null}
      <p className="slate-label" style={{ marginBottom: 6 }}>
        Add to Form
      </p>
      {addGroups.map((group) => {
        const types = ADDABLE_TYPES.filter((t) => t.group === group);
        const expanded = openAddGroups.has(group);
        return (
          <div key={group} className="slate-add-group">
            <button
              type="button"
              className="slate-add-group-trigger"
              aria-expanded={expanded}
              onClick={() => toggleAddGroup(group)}
            >
              <span>{group}</span>
              <span className="slate-add-group-meta">
                <span className="slate-add-group-count">{types.length}</span>
                <span
                  className={`slate-collapsible-chevron${expanded ? ' slate-collapsible-chevron--open' : ''}`}
                  aria-hidden
                />
              </span>
            </button>
            {expanded && (
              <div className="slate-add-group-grid">
                {types.map((t) => (
                  <button
                    key={t.type}
                    type="button"
                    className="slate-btn slate-add-type-btn"
                    onClick={() => {
                      onAddQuestion(t.type);
                      setAddOpen(false);
                    }}
                  >
                    <span className="slate-add-type-glyph" aria-hidden>
                      <TypeIcon type={t.type} />
                    </span>
                    {/* A span, so a label that wraps stays left-aligned with the rest. */}
                    <span className="slate-add-type-label">{t.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
        <button
          type="button"
          className="slate-btn slate-btn--ghost slate-btn--compact"
          onClick={() => setAddOpen(false)}
        >
          Cancel
        </button>
      </div>
    </div>
  );

  const addPopover =
    addOpen &&
    createPortal(
      phone ? <div className="slate-m-sheet-backdrop">{addPalette}</div> : addPalette,
      portalRoot,
    );

  return (
    <>
      <aside className="slate-rail slate-rail--left">
        <div className="slate-rail-pad">
          <label className="slate-label" htmlFor="form-name-input">
            Form
          </label>
          <input
            id="form-name-input"
            className="slate-input"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            maxLength={FORM_NAME_MAX}
            placeholder="Untitled Form"
          />
        </div>

        <Divider />

        <div className="slate-rail-pad" style={{ paddingTop: 8 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <p className="slate-label" style={{ margin: 0 }}>
              Questions
            </p>
            <button
              type="button"
              className="slate-btn slate-btn--ghost slate-btn--compact slate-btn--xs"
              onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
            >
              {selectMode ? 'Done' : 'Select'}
            </button>
          </div>
          {selectMode && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--slate-dim)' }}>
                {checked.size} selected
              </span>
              <button
                type="button"
                className="slate-btn slate-btn--danger slate-btn--compact slate-btn--xs"
                disabled={checked.size === 0}
                onClick={async () => {
                  const ok = await onBulkDelete([...checked]);
                  if (ok) exitSelectMode();
                }}
              >
                Delete selected
              </button>
            </div>
          )}

          <div
            ref={wrapRef}
            className={`slate-outline-list-wrap${showDragChrome ? ' slate-outline-list-wrap--dragging' : ''}`}
          >
            <ul
              ref={listRef}
              className={`slate-outline-list${showDragChrome ? ' slate-outline-list--dragging' : ''}`}
            >
              {schema.questions.map((q, i) => {
                const isSelected = selectedId === q.id;
                const pinned = q.type === 'welcome' || q.type === 'thanks';
                const titleText =
                  typeof q.title === 'string' ? plainText(q.title) : '(dynamic title)';
                const canDrag = !pinned && !selectMode;
                const isLifted = draggingId === q.id && (dragActive || isSettling);

                const startReorder = (
                  e: PointerEvent<HTMLButtonElement>,
                  row: HTMLButtonElement,
                ) => {
                  if (!canDrag || e.button !== 0) return;
                  beginPointerDrag(
                    q.id,
                    i,
                    e.clientX,
                    e.clientY,
                    row.getBoundingClientRect(),
                    e.pointerId,
                    e.currentTarget,
                  );
                };

                return (
                  <li
                    key={q.id}
                    className={`slate-outline-item${isLifted ? ' slate-outline-item--lifted' : ''}${landedId === q.id ? ' slate-outline-item--landed' : ''}`}
                  >
                    <div className="slate-outline-item-inner">
                      {selectMode && !pinned && (
                        <input
                          type="checkbox"
                          checked={checked.has(q.id)}
                          onChange={() => toggleChecked(q.id)}
                          aria-label={`Select ${titleText || q.id}`}
                        />
                      )}
                      {canDrag && (
                        <button
                          type="button"
                          className="slate-outline-grip"
                          aria-label={`Reorder ${titleText || q.id}`}
                          onPointerDown={(e) => {
                            const row = e.currentTarget.parentElement?.querySelector(
                              '.slate-outline-row',
                            ) as HTMLButtonElement | null;
                            if (!row) return;
                            // Phones: a swipe that starts here scrolls; a short hold lifts.
                            if (phone && e.pointerType !== 'mouse') {
                              if (!canDrag || e.button !== 0) return;
                              beginTouchHold(
                                q.id,
                                i,
                                e.clientX,
                                e.clientY,
                                row,
                                e.pointerId,
                                e.currentTarget,
                              );
                              return;
                            }
                            startReorder(e, row);
                          }}
                        >
                          <GripIcon />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`slate-outline-row${isSelected && !isLifted ? ' slate-outline-row--selected' : ''}`}
                        style={{
                          flex: 1,
                          cursor: canDrag ? 'grab' : undefined,
                          touchAction: canDrag && !phone ? 'none' : undefined,
                        }}
                        onClick={() => {
                          if (didDragRef.current) {
                            didDragRef.current = false;
                            return;
                          }
                          if (selectMode && !pinned) toggleChecked(q.id);
                          else onSelect(q.id);
                        }}
                        onPointerDown={(e) => {
                          // Phones scroll with a finger on the list; the grip drags.
                          // A new tap is its own: a card lifted from a grip earlier
                          // must not swallow this row's click.
                          if (phone && e.pointerType !== 'mouse') {
                            didDragRef.current = false;
                            return;
                          }
                          if (!canDrag) return;
                          startReorder(e, e.currentTarget);
                        }}
                      >
                        <span className="slate-outline-idx">{String(i + 1).padStart(2, '0')}</span>
                        <span className="slate-outline-glyph" aria-hidden>
                          <TypeIcon type={q.type} size={15} />
                        </span>
                        <span className="slate-outline-title">{titleText || '(no title)'}</span>
                        {pinned && (
                          <span className="slate-badge" style={{ fontSize: 9, padding: '0 5px' }}>
                            pinned
                          </span>
                        )}
                      </button>
                    </div>
                    {!pinned && !selectMode && (
                      <div className="slate-outline-actions">
                        {i > 0 && schema.questions[i - 1]?.type !== 'welcome' && (
                          <button
                            type="button"
                            className="slate-icon-btn"
                            onClick={() => onReorder(q.id, 'up')}
                            aria-label="Move up"
                            title="Move up"
                          >
                            ↑
                          </button>
                        )}
                        {i < schema.questions.length - 1 &&
                          schema.questions[i + 1]?.type !== 'thanks' && (
                            <button
                              type="button"
                              className="slate-icon-btn"
                              onClick={() => onReorder(q.id, 'down')}
                              aria-label="Move down"
                              title="Move down"
                            >
                              ↓
                            </button>
                          )}
                        <button
                          type="button"
                          className="slate-icon-btn"
                          onClick={() => onDuplicate(q.id)}
                          aria-label="Duplicate"
                          title="Duplicate"
                        >
                          ⧉
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {showDropLine && lineY !== null ? (
              <div
                className={`slate-outline-drop-line${lineAnimated ? ' slate-outline-drop-line--animated' : ''}${isSettling ? ' slate-outline-drop-line--settling' : ''}`}
                style={{ transform: `translateY(${lineY}px)` }}
                aria-hidden
              />
            ) : null}
          </div>

          <div ref={addAnchorRef} style={{ marginTop: 10 }}>
            <button
              type="button"
              className="slate-btn slate-btn--primary"
              onClick={() => setAddOpen((open) => !open)}
              aria-expanded={addOpen}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              + Add
            </button>
          </div>
        </div>

        <Divider />

        <div className="slate-rail-pad">
          <button
            type="button"
            className="slate-rail-toggle"
            onClick={() => setSettingsOpen(!settingsOpen)}
            aria-expanded={settingsOpen}
          >
            <span style={{ fontSize: 12, opacity: 0.6 }}>{settingsOpen ? '▾' : '▸'}</span>
            <span className="slate-label" style={{ margin: 0 }}>
              Settings
            </span>
          </button>

          {settingsOpen && (
            <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
              <label>
                <span className="slate-label">Brand Name (Shown to User)</span>
                <input
                  className="slate-input"
                  value={schema.brand.name}
                  onChange={(e) => onBrandChange(e.target.value)}
                />
              </label>
              <label>
                <span className="slate-label">Logo URL</span>
                <input
                  className="slate-input"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://"
                  value={logoValue}
                  aria-describedby="form-logo-hint"
                  onChange={(e) => onLogoChange(e.target.value)}
                />
                <span
                  id="form-logo-hint"
                  className="slate-help"
                  style={{
                    display: 'block',
                    ...(logoRejected ? { color: 'var(--slate-warn)' } : {}),
                  }}
                >
                  {logoRejected
                    ? 'Not shown — use an https:// image link'
                    : 'https:// image, shown next to your form name'}
                </span>
              </label>
              <label>
                <span className="slate-label">Theme</span>
                <SlateSelect
                  value={String(schema.theme) as ThemeName}
                  options={THEMES}
                  aria-label="Theme"
                  onChange={onThemeChange}
                />
              </label>
              <label>
                <span className="slate-label">Theme Mode</span>
                <SlateSelect
                  value={schema.themeMode}
                  options={MODES}
                  aria-label="Theme mode"
                  onChange={onThemeModeChange}
                />
              </label>
              <label>
                <span className="slate-label">Step Sound</span>
                <SlateSelect
                  value={resolveFormSound(schema.sound)}
                  options={FORM_SOUND_OPTIONS}
                  aria-label="Step sound (includes typewriter ticks while typing)"
                  onChange={onSoundChange}
                />
              </label>
            </div>
          )}
        </div>
      </aside>

      {ghost && ghostQuestion && ghostIndex >= 0 ? (
        <div
          ref={ghostElRef}
          className={`slate-outline-drag-ghost slate-outline-drag-ghost--${phase}`}
          style={
            isSettling
              ? { width: ghost.width }
              : {
                  transform: `translate3d(${ghost.x}px, ${ghost.y}px, 0)`,
                  width: ghost.width,
                }
          }
          aria-hidden
        >
          <div className="slate-outline-card">
            <p className="slate-outline-ghost-label">{ghostTitle || '(no title)'}</p>
          </div>
        </div>
      ) : null}
      {addPopover}
    </>
  );
}

function GripIcon() {
  return (
    <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor" aria-hidden>
      <circle cx="2" cy="2" r="1" />
      <circle cx="6" cy="2" r="1" />
      <circle cx="2" cy="6" r="1" />
      <circle cx="6" cy="6" r="1" />
      <circle cx="2" cy="10" r="1" />
      <circle cx="6" cy="10" r="1" />
    </svg>
  );
}

function Divider() {
  return (
    <div
      style={{
        height: 1,
        flexShrink: 0,
        background: 'var(--slate-border)',
        margin: '0 12px',
      }}
      aria-hidden
    />
  );
}
