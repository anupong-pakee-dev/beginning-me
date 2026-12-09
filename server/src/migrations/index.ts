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
];
