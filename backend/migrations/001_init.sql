CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext NOT NULL UNIQUE,
  display_name  text NOT NULL,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE capsules (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title            text NOT NULL,
  message          text,
  location         geography(Point, 4326) NOT NULL,
  unlock_radius_m  integer NOT NULL DEFAULT 50
                   CHECK (unlock_radius_m BETWEEN 5 AND 1000),
  unlock_at        timestamptz,
  visibility       text NOT NULL DEFAULT 'public'
                   CHECK (visibility IN ('public', 'private')),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE capsule_items (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  capsule_id   uuid NOT NULL REFERENCES capsules(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('photo', 'audio')),
  storage_key  text NOT NULL,
  mime_type    text NOT NULL,
  size_bytes   bigint NOT NULL CHECK (size_bytes > 0),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE capsule_recipients (
  capsule_id uuid NOT NULL REFERENCES capsules(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (capsule_id, user_id)
);

CREATE TABLE capsule_opens (
  capsule_id uuid NOT NULL REFERENCES capsules(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opened_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (capsule_id, user_id)
);

CREATE INDEX capsules_location_gix ON capsules USING GIST (location);
CREATE INDEX capsules_owner_idx    ON capsules (owner_id);
CREATE INDEX items_capsule_idx     ON capsule_items (capsule_id);