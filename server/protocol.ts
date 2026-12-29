// What the app and the server say to each other, as JSON over one WebSocket at /hub.
// The server knows names, friendships and which tables are open. It never sees cards.

/** 3 to 14 letters, digits, spaces, _ or -, starting and ending with a letter or digit. Unique, ignoring case. */
export const NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{1,12}[\p{L}\p{N}]$/u;
export const CODE = /^[A-Z2-9]{8}$/;

export type ToServer =
  /** Always first. `key` is this device's secret: 36 characters from crypto.randomUUID(). A new name with a known key renames. */
  | { t: 'hi'; name: string; key: string }
  /** I run this table. Sent again whenever something changes. `seats` has a name per seat, null for a bot. */
  | { t: 'host'; code: string; title: string; seats: (string | null)[] }
  | { t: 'unhost' }
  /** I sit at this table (hosts too). Knowing the code of an open table is the proof. */
  | { t: 'at'; code: string }
  | { t: 'away' }
  /** Friend requests: only to someone at the same table. */
  | { t: 'ask'; name: string }
  | { t: 'accept'; name: string }
  | { t: 'refuse'; name: string }
  | { t: 'drop'; name: string }; // stop being friends, or take back a request

export interface LiveTable { code: string; title: string; host: string; seats: (string | null)[] }

export type FromServer =
  | { t: 'no'; why: 'taken' | 'bad' | 'slow' } // the name is in use, not allowed, or too many tries
  /** Everything this person may know. Sent after `hi` and after every change that affects them. */
  | {
      t: 'state';
      name: string;
      friends: { name: string; on: boolean }[];
      asks: string[]; // they asked me
      sent: string[]; // I asked them
      here: string[]; // others at my table who have a name on the server
      tables: LiveTable[]; // open tables of accepted friends only
    };
// The plain text 'ping' is answered with 'pong'.
