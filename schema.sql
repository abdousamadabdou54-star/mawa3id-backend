-- Neon/PostgreSQL schema for the booking API.
-- Run with `npm run migrate` after setting DATABASE_URL.

CREATE TABLE IF NOT EXISTS users (
  id            UUID         PRIMARY KEY,
  name          VARCHAR(120) NOT NULL,
  email         VARCHAR(190) NOT NULL UNIQUE,
  phone         VARCHAR(40)  NOT NULL DEFAULT '',
  role          VARCHAR(20)  NOT NULL DEFAULT 'customer'
                CHECK (role IN ('customer', 'provider')),
  password_hash VARCHAR(255) NOT NULL,
  created_at    BIGINT       NOT NULL
);

CREATE TABLE IF NOT EXISTS services (
  id               UUID          PRIMARY KEY,
  name             VARCHAR(160)  NOT NULL,
  description      TEXT          NOT NULL,
  category         VARCHAR(120)  NOT NULL DEFAULT '',
  translations     JSONB         NOT NULL DEFAULT '{}'::jsonb,
  price            DECIMAL(10,2) NOT NULL DEFAULT 0,
  duration_minutes INT           NOT NULL DEFAULT 30,
  is_active        BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at       BIGINT        NOT NULL
);
ALTER TABLE services
  ADD COLUMN IF NOT EXISTS translations JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS idx_services_name ON services (name);

CREATE TABLE IF NOT EXISTS appointments (
  id               UUID          PRIMARY KEY,
  service_id       UUID          NOT NULL,
  service_name     VARCHAR(160)  NOT NULL,
  service_name_translations JSONB NOT NULL DEFAULT '{}'::jsonb,
  customer_id      UUID          NOT NULL,
  customer_name    VARCHAR(120)  NOT NULL,
  customer_phone   VARCHAR(40)   NOT NULL DEFAULT '',
  date_time        BIGINT        NOT NULL,
  duration_minutes INT           NOT NULL DEFAULT 30,
  price            DECIMAL(10,2) NOT NULL DEFAULT 0,
  created_at       BIGINT        NOT NULL,
  notes            TEXT          NOT NULL,
  status           VARCHAR(20)   NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled'))
);
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS service_name_translations JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS idx_appointments_customer ON appointments (customer_id);
CREATE INDEX IF NOT EXISTS idx_appointments_datetime ON appointments (date_time);

-- Seed example services without overwriting provider edits or translations.
INSERT INTO services
  (id, name, description, category, translations, price, duration_minutes, is_active, created_at)
VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    'استشارة عامة',
    'استشارة أولية مع المختص لتقييم الحالة وتحديد الخطة المناسبة.',
    'استشارات',
    '{"ar":{"name":"استشارة عامة","description":"استشارة أولية مع المختص لتقييم الحالة وتحديد الخطة المناسبة.","category":"استشارات"},"en":{"name":"General consultation","description":"An initial consultation with a specialist to assess your needs and agree on a suitable plan.","category":"Consultations"},"fr":{"name":"Consultation générale","description":"Une première consultation avec un spécialiste pour évaluer vos besoins et définir un plan adapté.","category":"Consultations"},"ary":{"name":"استشارة عامة","description":"جلسة أولى مع المختص باش يشوف الحالة ويحدد معاك الخطة المناسبة.","category":"استشارات"}}'::jsonb,
    200.00, 30, TRUE, floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'فحص شامل',
    'فحص مفصل يشمل كل الجوانب الأساسية مع تقرير مكتوب.',
    'فحوصات',
    '{"ar":{"name":"فحص شامل","description":"فحص مفصل يشمل كل الجوانب الأساسية مع تقرير مكتوب.","category":"فحوصات"},"en":{"name":"Comprehensive checkup","description":"A detailed checkup covering the essential areas, with a written report.","category":"Checkups"},"fr":{"name":"Bilan complet","description":"Un examen détaillé couvrant les points essentiels, avec un rapport écrit.","category":"Bilans"},"ary":{"name":"فحص شامل","description":"فحص مفصل كيشمل الجوانب المهمة كاملة ومعاه تقرير مكتوب.","category":"فحوصات"}}'::jsonb,
    350.00, 45, TRUE, floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
  ),
  (
    '33333333-3333-4333-8333-333333333333',
    'استشارة عن بعد',
    'استشارة عبر مكالمة فيديو من منزلك.',
    'استشارات',
    '{"ar":{"name":"استشارة عن بعد","description":"استشارة عبر مكالمة فيديو من منزلك.","category":"استشارات"},"en":{"name":"Remote consultation","description":"A consultation by video call from the comfort of your home.","category":"Consultations"},"fr":{"name":"Consultation à distance","description":"Une consultation par appel vidéo depuis le confort de votre domicile.","category":"Consultations"},"ary":{"name":"استشارة عن بعد","description":"استشارة بالفيديو وانت مرتاح فدارك.","category":"استشارات"}}'::jsonb,
    150.00, 20, TRUE, floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
  )
ON CONFLICT (id) DO UPDATE
SET translations = CASE
  WHEN services.translations = '{}'::jsonb THEN EXCLUDED.translations
  ELSE services.translations
END;

-- These views expose numbers for display only; UUID primary keys never change.
CREATE OR REPLACE VIEW users_numbered AS
SELECT ROW_NUMBER() OVER (ORDER BY created_at, id) AS display_id, users.*
FROM users;

CREATE OR REPLACE VIEW services_numbered AS
SELECT ROW_NUMBER() OVER (ORDER BY created_at, id) AS display_id, services.*
FROM services;

CREATE OR REPLACE VIEW appointments_numbered AS
SELECT ROW_NUMBER() OVER (ORDER BY created_at, id) AS display_id, appointments.*
FROM appointments;
