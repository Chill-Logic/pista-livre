/** Who a note belongs to (polymorphic, like Document). Starts with the rental. */
export const NOTE_OWNER_TYPES = ["RENTAL", "CUSTOMER"] as const;

/** A record a note can hang on. */
export interface NoteOwnerRef {
  type: NoteOwnerType;
  id: string;
}
export type NoteOwnerType = (typeof NOTE_OWNER_TYPES)[number];

/** A staff-only note about a record: optional title, text, and attachments (Document NOTE). */
export interface Note {
  id: string;
  ownerType: NoteOwnerType;
  ownerId: string;
  title: string | null;
  body: string;
  authorUserId: string | null;
  authorName: string;
  /** Last time the title/text changed (null = never edited). */
  editedAt: Date | null;
  createdAt: Date;
}

export const NOTE_TITLE_MAX = 160;
export const NOTE_BODY_MAX = 20_000;
