/**
 * Neon generated-style types for Slate admin (ADR-029).
 * Hand-maintained to avoid codegen in CI; update when migrations change.
 */

import type { Schema } from '@/index.js';

export type FormStatus = 'draft' | 'published';

export type DbFormRow = {
  id: string;
  name: string;
  slug: string;
  schema: Schema;
  published_schema: Schema | null;
  status: FormStatus;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  /**
   * Generated from `fill_password_hash is not null` (ADR-043). Read-only.
   * The hash column itself is deliberately absent from these types — the
   * browser never selects it.
   */
  fill_locked?: boolean;
  /**
   * The form name as of the last Publish (migration 017, ADR-061): the public title.
   * Kept by a trigger; a write is honoured only when it equals `name` on a live
   * published row (Republish of a rename). Missing before 017.
   */
  published_name?: string | null;
  /** Close settings + tracked links (migration 019, ADR-063). Missing before 019. */
  closes_at?: string | null;
  max_responses?: number | null;
  closed_message?: string | null;
  tracked_sources?: Array<{ name: string; src: string; createdAt: string }> | null;
  /**
   * New-response emails to the owner (migration 023, ADR-072). Missing before 023. Written only
   * through `set_form_notify_email`; a form save never sends it.
   */
  notify_email?: boolean;
};

/** Explicit owner-hydrate column list. Never `*` — that would pull `fill_password_hash`. */
export const FORM_OWNER_COLUMNS =
  'id,name,slug,schema,published_schema,status,owner_id,created_at,updated_at,deleted_at,fill_locked,published_name,closes_at,max_responses,closed_message,tracked_sources,notify_email';

/** 019's columns: written only when a hydrate has read all four (ADR-063). */
export const FORM_CLOSE_COLUMNS = [
  'closes_at',
  'max_responses',
  'closed_message',
  'tracked_sources',
] as const;

/** Owner columns a database may not have yet (012, 017, 019, 023). Hydrate drops them one by one if missing. */
export const FORM_OPTIONAL_COLUMNS = [
  'notify_email',
  'tracked_sources',
  'closed_message',
  'max_responses',
  'closes_at',
  'published_name',
  'fill_locked',
] as const;

export type DbSubmissionRow = {
  id: string;
  form_id: string;
  answers: Record<string, unknown>;
  meta: Record<string, unknown>;
  received_at: string;
  deleted_at: string | null;
};

export type DbFormFileRow = {
  id: string;
  form_id: string;
  submission_id: string | null;
  storage_path: string;
  filename: string;
  mime: string | null;
  size_bytes: number | null;
  created_at: string;
};

type FormsInsert = Partial<DbFormRow> & Pick<DbFormRow, 'name' | 'slug' | 'schema'>;
type SubmissionsInsert = Partial<DbSubmissionRow> & Pick<DbSubmissionRow, 'form_id' | 'answers'>;

export type Database = {
  public: {
    Tables: {
      forms: {
        Row: DbFormRow;
        Insert: FormsInsert;
        Update: Partial<DbFormRow>;
        Relationships: [];
      };
      submissions: {
        Row: DbSubmissionRow;
        Insert: SubmissionsInsert;
        Update: Partial<DbSubmissionRow>;
        Relationships: [];
      };
      form_files: {
        Row: DbFormFileRow;
        Insert: Partial<DbFormFileRow> &
          Pick<DbFormFileRow, 'form_id' | 'storage_path' | 'filename'>;
        Update: Partial<DbFormFileRow>;
        Relationships: [];
      };
      feedback: {
        Row: {
          id: string;
          owner_id: string | null;
          email: string | null;
          message: string;
          path: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          owner_id?: string | null;
          email?: string | null;
          message: string;
          path?: string | null;
          created_at?: string;
        };
        Update: {
          message?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      /**
       * Pre-8b public lookup. Not called by this app since ADR-061 (the fill page
       * asks submitresponse `GET ?op=form`); 018 revokes Data API EXECUTE.
       */
      get_form_by_slug: {
        Args: { p_slug: string };
        Returns: {
          id: string;
          name: string;
          slug: string;
          /** Missing until migration 012 is applied. */
          locked?: boolean;
          schema: Schema | null;
        }[];
      };
      set_form_fill_password: {
        Args: { p_form_id: string; p_password: string };
        Returns: boolean;
      };
      can_sign_in: {
        Args: { p_email: string };
        Returns: boolean;
      };
      list_team_allowlist: {
        Args: Record<string, never>;
        Returns: { email: string; created_at: string }[];
      };
      add_team_allowlist: {
        Args: { p_email: string };
        Returns: string;
      };
      remove_team_allowlist: {
        Args: { p_email: string };
        Returns: boolean;
      };
      is_psw_team: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      auth_email: {
        Args: Record<string, never>;
        Returns: string;
      };
      auth_uid: {
        Args: Record<string, never>;
        Returns: string;
      };
      form_quota_limit: {
        Args: Record<string, never>;
        Returns: number;
      };
      form_quota_status: {
        Args: Record<string, never>;
        Returns: { used: number; max_forms: number }[];
      };
      list_form_collaborators: {
        Args: { p_form_id: string };
        Returns: { email: string; created_at: string }[];
      };
      add_form_collaborator: {
        Args: { p_form_id: string; p_email: string };
        Returns: string;
      };
      remove_form_collaborator: {
        Args: { p_form_id: string; p_email: string };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

/** `schema` is null exactly when `locked` — the gate unlocks it (ADR-043). */
/** Why the public page is closed (ADR-063), and the owner's message if any. */
export type FormClosedInfo = { reason: 'date' | 'full'; message: string | null };

/** Spots left per sign-up question and slot (ADR-066), as the submit Function counts them. */
export type SlotsLeftPayload = Record<string, Record<string, number>>;

export type PublishedFormPayload =
  | {
      id: string;
      name: string;
      slug: string;
      locked: false;
      schema: Schema;
      closed?: undefined;
      slotsLeft?: SlotsLeftPayload;
    }
  | { id: string; name: string; slug: string; locked: true; schema: null; closed?: undefined }
  | {
      id: string;
      name: string;
      slug: string;
      locked: boolean;
      schema: null;
      closed: FormClosedInfo;
    };
