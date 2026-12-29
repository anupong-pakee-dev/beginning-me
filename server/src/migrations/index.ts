/**
 * Every schema change goes through a migration with both `up` and `down`.
 * Append new migrations to the end of the list; never edit one that has shipped.
 */
export interface Migration {
  id: string;
  up: string;
  down: string;
}

export const migrations: Migration[] = [
  {
    id: '001_init',
    up: `
      CREATE TABLE users (
        id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email             text NOT NULL CHECK (email = lower(email)),
        password_hash     text NOT NULL,
        locale            text NOT NULL DEFAULT 'th' CHECK (locale IN ('th', 'en')),
        email_verified_at timestamptz,
        settings          jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at        timestamptz NOT NULL DEFAULT now(),
        updated_at        timestamptz NOT NULL DEFAULT now(),
        deleted_at        timestamptz
      );
      CREATE UNIQUE INDEX users_email_active_uq ON users (email) WHERE deleted_at IS NULL;

      CREATE TABLE entries (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type        text NOT NULL CHECK (type IN ('income', 'expense')),
        name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
        amount      bigint NOT NULL CHECK (amount > 0 AND amount <= 99999999999),
        occurred_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Bangkok')::date),
        meta        jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        deleted_at  timestamptz
      );
      CREATE INDEX entries_user_occurred_idx ON entries (user_id, occurred_on);

      CREATE TABLE auth_tokens (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose    text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
        token_hash text NOT NULL UNIQUE,
        expires_at timestamptz NOT NULL,
        used_at    timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX auth_tokens_user_purpose_idx ON auth_tokens (user_id, purpose);

      CREATE TABLE sessions (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash text NOT NULL UNIQUE,
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        user_agent text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX sessions_user_idx ON sessions (user_id);
    `,
    down: `
      DROP TABLE IF EXISTS sessions;
      DROP TABLE IF EXISTS auth_tokens;
      DROP TABLE IF EXISTS entries;
      DROP TABLE IF EXISTS users;
    `,
  },
  {
    id: '002_savings',
    up: `
      CREATE TABLE savings_goals (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
        target_amount bigint NOT NULL CHECK (target_amount > 0 AND target_amount <= 99999999999),
        created_at    timestamptz NOT NULL DEFAULT now(),
        updated_at    timestamptz NOT NULL DEFAULT now(),
        deleted_at    timestamptz
      );
      CREATE INDEX savings_goals_user_idx ON savings_goals (user_id);

      CREATE TABLE savings_deposits (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        goal_id     uuid NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount      bigint NOT NULL CHECK (amount > 0 AND amount <= 99999999999),
        occurred_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Bangkok')::date),
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        deleted_at  timestamptz
      );
      CREATE INDEX savings_deposits_goal_idx ON savings_deposits (goal_id);
      CREATE INDEX savings_deposits_user_occurred_idx ON savings_deposits (user_id, occurred_on);
    `,
    down: `
      DROP TABLE IF EXISTS savings_deposits;
      DROP TABLE IF EXISTS savings_goals;
    `,
  },
  {
    id: '003_savings_target_month',
    up: `
      -- Optional "reach the goal by" month, stored as the 1st of that month.
      ALTER TABLE savings_goals ADD COLUMN target_month date CHECK (target_month IS NULL OR extract(day FROM target_month) = 1);
    `,
    down: `
      ALTER TABLE savings_goals DROP COLUMN IF EXISTS target_month;
    `,
  },
  {
    id: '004_sso',
    up: `
      -- Sign-in through note_me: the note_me account id this user is linked to.
      ALTER TABLE users ADD COLUMN sso_subject text;
      CREATE UNIQUE INDEX users_sso_subject_uq ON users (sso_subject) WHERE sso_subject IS NOT NULL;
      -- The session note_me keeps for this sign-in, and when it was last confirmed there.
      ALTER TABLE sessions ADD COLUMN sso_session_id text;
      ALTER TABLE sessions ADD COLUMN sso_checked_at timestamptz;
    `,
    down: `
      ALTER TABLE sessions DROP COLUMN IF EXISTS sso_checked_at;
      ALTER TABLE sessions DROP COLUMN IF EXISTS sso_session_id;
      DROP INDEX IF EXISTS users_sso_subject_uq;
      ALTER TABLE users DROP COLUMN IF EXISTS sso_subject;
    `,
  },
  {
    id: '005_note_links',
    up: `
      -- The note_me note attached to an entry (either side may start the link).
      ALTER TABLE entries ADD COLUMN note_id text;
      CREATE INDEX entries_note_idx ON entries (user_id, note_id) WHERE note_id IS NOT NULL;
    `,
    down: `
      DROP INDEX IF EXISTS entries_note_idx;
      ALTER TABLE entries DROP COLUMN IF EXISTS note_id;
    `,
  },
  {
    id: '006_note_items_and_savings',
    up: `
      -- A ticked to-do item in note_me can become an entry or a deposit (the item it came from).
      ALTER TABLE entries ADD COLUMN note_item_ids text[] NOT NULL DEFAULT '{}';
      -- Deposits made from a note, and the monthly to-do note made for a goal.
      ALTER TABLE savings_deposits ADD COLUMN note_id text;
      ALTER TABLE savings_deposits ADD COLUMN note_item_ids text[] NOT NULL DEFAULT '{}';
      ALTER TABLE savings_goals ADD COLUMN note_id text;
      CREATE INDEX savings_deposits_note_idx ON savings_deposits (user_id, note_id) WHERE note_id IS NOT NULL;
      CREATE INDEX savings_goals_note_idx ON savings_goals (user_id, note_id) WHERE note_id IS NOT NULL;
    `,
    down: `
      DROP INDEX IF EXISTS savings_goals_note_idx;
      DROP INDEX IF EXISTS savings_deposits_note_idx;
      ALTER TABLE savings_goals DROP COLUMN IF EXISTS note_id;
      ALTER TABLE savings_deposits DROP COLUMN IF EXISTS note_item_ids;
      ALTER TABLE savings_deposits DROP COLUMN IF EXISTS note_id;
      ALTER TABLE entries DROP COLUMN IF EXISTS note_item_ids;
    `,
  },
  {
    id: '007_rate_limits',
    up: `
      -- Attempts per key (a hash) in the current window; nothing here needs to survive a crash.
      CREATE UNLOGGED TABLE rate_limits (
        key      text PRIMARY KEY,
        count    integer NOT NULL,
        reset_at timestamptz NOT NULL
      );
    `,
    down: `
      DROP TABLE IF EXISTS rate_limits;
    `,
  },
  {
    id: '008_entry_position',
    up: `
      -- Place in the month's list once the person has arranged it by hand; null = by date.
      ALTER TABLE entries ADD COLUMN position integer;
    `,
    down: `
      ALTER TABLE entries DROP COLUMN IF EXISTS position;
    `,
  },
  {
    id: '009_savings_position',
    up: `
      -- Order made by hand: goals among themselves, deposits within their day; null = by date.
      ALTER TABLE savings_goals ADD COLUMN position integer;
      ALTER TABLE savings_deposits ADD COLUMN position integer;
    `,
    down: `
      ALTER TABLE savings_deposits DROP COLUMN IF EXISTS position;
      ALTER TABLE savings_goals DROP COLUMN IF EXISTS position;
    `,
  },
  {
    id: '010_locale_ja',
    up: `
      ALTER TABLE users DROP CONSTRAINT users_locale_check;
      ALTER TABLE users ADD CONSTRAINT users_locale_check CHECK (locale IN ('th', 'en', 'ja'));
    `,
    down: `
      UPDATE users SET locale = 'en' WHERE locale = 'ja';
      ALTER TABLE users DROP CONSTRAINT users_locale_check;
      ALTER TABLE users ADD CONSTRAINT users_locale_check CHECK (locale IN ('th', 'en'));
    `,
  },
];
