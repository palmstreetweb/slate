/**
 * Field UIs that load on demand (ADR-063). The engine's core chunk keeps the
 * field every question type starts with; heavier variants (star and face
 * scales, the slider, the stepper, date ranges and times — and the new types
 * in later waves) live in their own chunks under `./ext/` and load only for a
 * schema that uses them.
 *
 * `<Form>` calls `preloadExtFields(schema.questions)` on mount, so a chunk
 * usually lands while the respondent is still on the welcome screen. Until it
 * does, the question shows its title and a quiet placeholder of the same
 * height; if it can't load (offline), a Try again button — never a blank form.
 *
 * Adding a UI: give it a key, a loader and a line in `extFieldKey`.
 *
 * Wave B (ADR-064) adds the contact block, the address, the signature pad,
 * package cards, and the Thank You screen's estimate reveal (not a field:
 * `estimateRevealComponent()` shares the same cache). Ranking, matrix and
 * picture choice moved here too, unchanged, to keep the core under budget.
 *
 * Wave C (ADR-065) adds swipe cards (picture choice and yes / no), pin the
 * spot, the voice note, location, the photo checklist and the availability
 * grid. The dropdown, the plain date, number, phone, website, legal consent
 * and NPS moved here too, unchanged, for the same reason.
 *
 * Wave D (ADR-066) adds sign-up slots.
 *
 * Multi choice and the Review step moved here too (ADR-070), to make room
 * for the pick-limit and path rules. Neither is ever the first screen of a
 * form the studio makes (it opens with a welcome screen).
 */

'use client';

import { Component, Suspense, lazy, useReducer, type ComponentType, type ReactNode } from 'react';
import type { LooseAnswers } from '@/types/Answers.js';
import type { Question } from '@/types/Question.js';
import type { FileUploadHandler } from '@/utils/createFileUploadHandler.js';
import type { FileUploadMeta } from '@/utils/fileUploadRef.js';
import { QuestionTitle } from './QuestionTitle.js';

/** The one prop contract every on-demand field implements. */
export type ExtFieldProps<Q extends Question = Question> = {
  question: Q;
  answers: LooseAnswers;
  /** The stored answer (undefined when unanswered). */
  value: LooseAnswers[string];
  /** Store the answer; no navigation. */
  onAnswer: (value: LooseAnswers[string]) => void;
  /** Store the answer and auto-advance after the ~220 ms commit beat. */
  onCommit: (value: LooseAnswers[string]) => void;
  /** Move on; the field has already validated and stored its answer. */
  onAdvance: () => void;
  /** Move on without the step sound — for an auto-advance right after a pick that pinged. */
  onAdvanceSilent?: () => void;
  /** Typewriter tick while typing (ADR-034). */
  onType?: () => void;
  /** The form's step sound on a discrete interaction (ADR-023). */
  ping?: () => void;
  /** Host storage for fields that take files (ADR-012). */
  onFileUpload?: FileUploadHandler;
  resolveFileUploadMeta?: (ref: string) => Promise<FileUploadMeta | null>;
  /** The form's currency for prices on package cards (ADR-064); default 'USD'. */
  currency?: string;
  /** Every question in the form (a location checks a typed ZIP against the address areas, ADR-065). */
  allQuestions?: ReadonlyArray<Question>;
  /** Sign-up slots (ADR-066): spots left per slot value, from the host; unknown slots show their capacity. */
  slotsLeft?: Readonly<Record<string, number>>;
  /**
   * The Review step (ADR-070): the answer-bearing questions on the
   * respondent's path, the core's answer formatter and the edit links,
   * passed in so its chunk imports none of the core's own modules.
   */
  review?: {
    rows: ReadonlyArray<Question>;
    format: (q: Question, v: unknown) => string;
    onEdit: (questionId: string) => void;
  };
};

export type ExtFieldKey =
  | 'file-upload'
  | 'scale-styled'
  | 'number-stepper'
  | 'date-extended'
  | 'contact-info'
  | 'address'
  | 'signature'
  | 'choice-cards'
  | 'ranking'
  | 'matrix'
  | 'picture-choice'
  | 'dropdown'
  | 'core-fields'
  | 'swipe'
  | 'image-pin'
  | 'voice-note'
  | 'location'
  | 'photo-checklist'
  | 'availability'
  | 'signup-slots'
  | 'multi-choice'
  | 'review';

/** Chunks on the same cache that aren't question fields. */
type ExtChunkKey = ExtFieldKey | 'estimate-reveal';

// The registry holds components for different question variants (and the
// estimate reveal); each loader knows its own props, so the map is loosely typed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyChunk = ComponentType<any>;

const LOADERS: Record<ExtChunkKey, () => Promise<{ default: AnyChunk }>> = {
  'file-upload': () => import('./ext/FileUploadExt.js'),
  'scale-styled': () => import('./ext/ScaleStyledField.js'),
  'number-stepper': () => import('./ext/NumberStepperField.js'),
  'date-extended': () => import('./ext/DateExtField.js'),
  'contact-info': () => import('./ext/ContactInfoField.js'),
  address: () => import('./ext/AddressField.js'),
  signature: () => import('./ext/SignatureField.js'),
  'choice-cards': () => import('./ext/ChoiceCardsField.js'),
  ranking: () => import('./ext/RankingExt.js'),
  matrix: () => import('./ext/MatrixExt.js'),
  'picture-choice': () => import('./ext/PictureChoiceExt.js'),
  dropdown: () => import('./ext/DropdownExt.js'),
  'core-fields': () => import('./ext/CoreFieldsExt.js'),
  swipe: () => import('./ext/SwipeField.js'),
  'image-pin': () => import('./ext/ImagePinField.js'),
  'voice-note': () => import('./ext/VoiceNoteField.js'),
  location: () => import('./ext/LocationField.js'),
  'photo-checklist': () => import('./ext/PhotoChecklistField.js'),
  availability: () => import('./ext/AvailabilityField.js'),
  'signup-slots': () => import('./ext/SignupSlotsField.js'),
  'multi-choice': () => import('./ext/MultiChoiceExt.js'),
  review: () => import('./ext/ReviewExt.js'),
  'estimate-reveal': () => import('./ext/EstimateReveal.js'),
};

/** The on-demand UI a question needs, or null for its core field. */
export function extFieldKey(q: Question): ExtFieldKey | null {
  switch (q.type) {
    case 'file_upload':
      return 'file-upload';
    case 'scale':
      return q.display === 'stars' || q.display === 'emoji' || q.display === 'slider'
        ? 'scale-styled'
        : 'core-fields';
    case 'number':
      return q.display === 'stepper' ? 'number-stepper' : 'core-fields';
    case 'date':
      return q.range || q.includeTime ? 'date-extended' : 'core-fields';
    case 'phone':
    case 'url':
    case 'legal':
    case 'nps':
      return 'core-fields';
    case 'contact_info':
      return 'contact-info';
    case 'address':
      return 'address';
    case 'signature':
      return 'signature';
    case 'single_choice':
      return q.display === 'cards' ? 'choice-cards' : null;
    case 'multi_choice':
      return 'multi-choice';
    case 'ranking':
      return 'ranking';
    case 'matrix':
      return 'matrix';
    case 'picture_choice':
      // Swipe cards store the same list of picks, so they need multi-select (ADR-065).
      return q.display === 'swipe' && q.multiple ? 'swipe' : 'picture-choice';
    case 'yes_no':
      return q.display === 'swipe' ? 'swipe' : null;
    case 'dropdown':
      return 'dropdown';
    case 'image_pin':
      return 'image-pin';
    case 'voice_note':
      return 'voice-note';
    case 'location':
      return 'location';
    case 'photo_checklist':
      return 'photo-checklist';
    case 'availability':
      return 'availability';
    case 'signup_slots':
      return 'signup-slots';
    case 'review':
      return 'review';
    default:
      return null;
  }
}

const loading = new Map<ExtChunkKey, Promise<{ default: AnyChunk }>>();

function load(key: ExtChunkKey): Promise<{ default: AnyChunk }> {
  let p = loading.get(key);
  if (!p) {
    p = LOADERS[key]();
    // A failed download is retried on the next request, not cached forever.
    p.catch(() => loading.delete(key));
    loading.set(key, p);
  }
  return p;
}

const components = new Map<ExtChunkKey, AnyChunk>();

function componentFor(key: ExtChunkKey): AnyChunk {
  let c = components.get(key);
  if (!c) {
    c = lazy(() => load(key));
    components.set(key, c);
  }
  return c;
}

/**
 * The Thank You screen's estimate reveal (ADR-064), on demand. Render it
 * inside a Suspense boundary with a plain-text fallback.
 */
export function estimateRevealComponent(): AnyChunk {
  return componentFor('estimate-reveal');
}

/** Start downloading every on-demand UI these questions use. Safe to call often. */
export function preloadExtFields(questions: ReadonlyArray<Question>): void {
  const keys = new Set<ExtChunkKey>();
  for (const q of questions) {
    const key = extFieldKey(q);
    if (key) keys.add(key);
    if (q.type === 'thanks' && q.showEstimate) keys.add('estimate-reveal');
  }
  keys.forEach((key) => {
    load(key).catch(() => {
      /* the field shows its own Try again */
    });
  });
}

type BoundaryProps = {
  title: string;
  onRetry: () => void;
  /** Try again reloads the page: the form keeps its answers across one. */
  reload?: boolean;
  children: ReactNode;
};

/**
 * A chunk that fails to download shows "Try again" instead of unmounting the
 * form (the respondent's own tap, never automatic). Browsers that load modules
 * natively remember a module that failed and refuse it again without asking
 * the network, so with `resume` on, Try again reloads the page and the answers
 * come back (GAP-06). Without it the page is the host's, and the engine never
 * reloads it (CON-05, SEC-4): Try again asks for the part again in place,
 * which works with bundlers that forget a failed download, and the message
 * also says the page can be reloaded — the respondent's call, since that
 * host keeps no answers across a reload.
 */
class ExtFieldBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div>
        <QuestionTitle text={this.props.title} />
        <p className="slate-err" role="alert">
          {`This question didn’t load. Check your connection and try again${this.props.reload ? '' : ', or reload the page'}.`}
        </p>
        <div className="slate-actions">
          <button type="button" className="slate-ok-btn" onClick={this.props.onRetry}>
            Try again
          </button>
        </div>
      </div>
    );
  }
}

/** Title + a placeholder the height of a typical field, while the chunk loads. */
function Loading({ title }: { title: string }) {
  return (
    <div aria-busy="true">
      <QuestionTitle text={title} />
      <div className="slate-ext-loading" aria-hidden="true" />
    </div>
  );
}

/**
 * Render the on-demand UI for `extKey`, with a loading state and a way to try
 * again: a reload when the form keeps its answers across one (`reload`, the
 * form's `resume`), else in place.
 */
export function ExtField({
  extKey,
  reload,
  ...props
}: ExtFieldProps & { extKey: ExtFieldKey; reload?: boolean }) {
  const [attempt, retried] = useReducer((n: number) => n + 1, 0);
  const title = typeof props.question.title === 'string' ? props.question.title : '';
  const Field = componentFor(extKey);
  return (
    <ExtFieldBoundary
      key={attempt}
      title={title}
      reload={reload}
      onRetry={() => {
        if (reload) location.reload();
        else {
          components.delete(extKey);
          retried();
        }
      }}
    >
      <Suspense fallback={<Loading title={title} />}>
        <Field {...props} />
      </Suspense>
    </ExtFieldBoundary>
  );
}
