'use strict';

const path = require('path');

// تحميل ملف .env محليًا إن وُجد (على Vercel تُقرأ المتغيّرات من لوحة التحكّم).
try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch (_) {
  // لا يوجد ملف .env — نتجاهل الخطأ.
}

const express = require('express');
const cors = require('cors');
const { randomUUID } = require('crypto');

const { query } = require('../lib/db');
const {
  signToken,
  requireAuth,
  mapUser,
  toStoredPassword,
  verifyPassword,
} = require('../lib/auth');

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// ---------------------------- مساعدات ----------------------------

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'];

function mapService(row) {
  return {
    id: String(row.id),
    displayId: row.display_id == null ? null : Number(row.display_id),
    name: row.name,
    description: row.description || '',
    category: row.category || '',
    translations: row.translations || {},
    price: Number(row.price),
    durationMinutes: Number(row.duration_minutes),
    isActive: Boolean(row.is_active),
  };
}

function mapAppointment(row) {
  return {
    id: String(row.id),
    displayId: row.display_id == null ? null : Number(row.display_id),
    serviceId: String(row.service_id),
    serviceName: row.service_name,
    serviceNameTranslations: row.service_name_translations || {},
    customerId: String(row.customer_id),
    customerName: row.customer_name,
    customerPhone: row.customer_phone || '',
    dateTime: Number(row.date_time),
    durationMinutes: Number(row.duration_minutes),
    price: Number(row.price),
    createdAt: Number(row.created_at),
    notes: row.notes || '',
    status: row.status,
  };
}

// ---------------------------- الحالة العامة ----------------------------

app.get('/api/health', async (req, res) => {
  try {
    await query('SELECT 1 AS database_connected');
    return res.json({ ok: true, database: true });
  } catch (error) {
    console.error('Database health check failed:', error.message);
    return res.status(503).json({ ok: false, database: false });
  }
});

// ---------------------------- المصادقة ----------------------------

app.post('/api/auth/register', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const phone = String(req.body.phone || '').trim();
    const role = req.body.role === 'provider' ? 'provider' : 'customer';

    if (name.length < 2) return res.status(400).json({ error: 'invalidName' });
    if (!EMAIL_PATTERN.test(email)) return res.status(400).json({ error: 'invalidEmail' });
    if (password.length < 6) return res.status(400).json({ error: 'passwordTooShort' });

    const existing = await query(
      'SELECT id FROM users WHERE email = $1 LIMIT 1',
      [email],
    );
    if (existing.length > 0) return res.status(409).json({ error: 'emailInUse' });

    const id = randomUUID();
    const stored = toStoredPassword(password);
    await query(
      'INSERT INTO users (id, name, email, phone, role, password_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [id, name, email, phone, role, stored, Date.now()],
    );

    const rows = await query(
      'SELECT * FROM users_numbered WHERE id = $1 LIMIT 1',
      [id],
    );
    const user = rows[0];
    return res.status(201).json({ token: signToken(user), user: mapUser(user) });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    const rows = await query(
      'SELECT * FROM users_numbered WHERE email = $1 LIMIT 1',
      [email],
    );
    if (rows.length === 0) return res.status(401).json({ error: 'invalidCredentials' });

    const row = rows[0];
    const valid = await verifyPassword(password, row.password_hash);
    if (!valid) return res.status(401).json({ error: 'invalidCredentials' });

    return res.json({ token: signToken(row), user: mapUser(row) });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/auth/me', requireAuth, async (req, res, next) => {
  try {
    const rows = await query(
      'SELECT * FROM users_numbered WHERE id = $1 LIMIT 1',
      [req.user.id],
    );
    if (rows.length === 0) return res.status(401).json({ error: 'unauthorized' });
    return res.json({ user: mapUser(rows[0]) });
  } catch (error) {
    return next(error);
  }
});

app.patch('/api/auth/profile', requireAuth, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const phone = String(req.body.phone || '').trim();
    if (name.length < 2) return res.status(400).json({ error: 'invalidName' });

    await query('UPDATE users SET name = $1, phone = $2 WHERE id = $3', [
      name,
      phone,
      req.user.id,
    ]);

    const rows = await query(
      'SELECT * FROM users_numbered WHERE id = $1 LIMIT 1',
      [req.user.id],
    );
    if (rows.length === 0) return res.status(404).json({ error: 'notFound' });
    return res.json({ user: mapUser(rows[0]) });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/auth/change-password', requireAuth, async (req, res, next) => {
  try {
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');
    if (newPassword.length < 6) return res.status(400).json({ error: 'passwordTooShort' });

    const rows = await query(
      'SELECT password_hash FROM users WHERE id = $1 LIMIT 1',
      [req.user.id],
    );
    if (rows.length === 0) return res.status(401).json({ error: 'unauthorized' });

    const valid = await verifyPassword(currentPassword, rows[0].password_hash);
    if (!valid) return res.status(401).json({ error: 'invalidCurrentPassword' });

    const stored = toStoredPassword(newPassword);
    await query('UPDATE users SET password_hash = $1 WHERE id = $2', [
      stored,
      req.user.id,
    ]);
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------- الخدمات ----------------------------

app.get('/api/services', async (req, res, next) => {
  try {
    const rows = await query(
      'SELECT * FROM services_numbered ORDER BY display_id ASC',
    );
    return res.json(rows.map(mapService));
  } catch (error) {
    return next(error);
  }
});

app.post('/api/services', requireAuth, async (req, res, next) => {
  try {
    if (req.user.role !== 'provider') return res.status(403).json({ error: 'forbidden' });
    // يقبل id من العميل (للمزامنة دون اتصال) ويكون الإدراج idempotent.
    const id = String(req.body.id || '').trim() || randomUUID();
    await query(
      `INSERT INTO services
        (id, name, description, category, translations, price, duration_minutes, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, description = EXCLUDED.description,
         category = EXCLUDED.category, translations = EXCLUDED.translations,
         price = EXCLUDED.price,
         duration_minutes = EXCLUDED.duration_minutes, is_active = EXCLUDED.is_active`,
      [
        id,
        String(req.body.name || '').trim(),
        String(req.body.description || ''),
        String(req.body.category || '').trim(),
        JSON.stringify(req.body.translations || {}),
        Number(req.body.price || 0),
        Number(req.body.durationMinutes || 30),
        req.body.isActive !== false,
        Date.now(),
      ],
    );
    const rows = await query(
      'SELECT * FROM services_numbered WHERE id = $1 LIMIT 1',
      [id],
    );
    return res.status(201).json(mapService(rows[0]));
  } catch (error) {
    return next(error);
  }
});

app.put('/api/services/:id', requireAuth, async (req, res, next) => {
  try {
    if (req.user.role !== 'provider') return res.status(403).json({ error: 'forbidden' });
    await query(
      `UPDATE services
       SET name = $1, description = $2, category = $3, translations = $4::jsonb,
       price = $5, duration_minutes = $6, is_active = $7
       WHERE id = $8`,
      [
        String(req.body.name || '').trim(),
        String(req.body.description || ''),
        String(req.body.category || '').trim(),
        JSON.stringify(req.body.translations || {}),
        Number(req.body.price || 0),
        Number(req.body.durationMinutes || 30),
        req.body.isActive !== false,
        req.params.id,
      ],
    );
    const rows = await query(
      'SELECT * FROM services_numbered WHERE id = $1 LIMIT 1',
      [req.params.id],
    );
    if (rows.length === 0) return res.status(404).json({ error: 'notFound' });
    return res.json(mapService(rows[0]));
  } catch (error) {
    return next(error);
  }
});

app.delete('/api/services/:id', requireAuth, async (req, res, next) => {
  try {
    if (req.user.role !== 'provider') return res.status(403).json({ error: 'forbidden' });
    await query('DELETE FROM services WHERE id = $1', [req.params.id]);
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

// ---------------------------- المواعيد ----------------------------

app.get('/api/appointments', requireAuth, async (req, res, next) => {
  try {
    const customerId = req.query.customerId ? String(req.query.customerId) : null;
    let rows;
    if (customerId) {
      // العميل لا يرى إلا مواعيده.
      const target = req.user.role === 'provider' ? customerId : req.user.id;
      rows = await query(
        'SELECT * FROM appointments_numbered WHERE customer_id = $1 ORDER BY date_time ASC',
        [target],
      );
    } else {
      if (req.user.role !== 'provider') {
        rows = await query(
          'SELECT * FROM appointments_numbered WHERE customer_id = $1 ORDER BY date_time ASC',
          [req.user.id],
        );
      } else {
        rows = await query(
          'SELECT * FROM appointments_numbered ORDER BY date_time ASC',
        );
      }
    }
    return res.json(rows.map(mapAppointment));
  } catch (error) {
    return next(error);
  }
});

app.post('/api/appointments', requireAuth, async (req, res, next) => {
  try {
    // يقبل id من العميل (للمزامنة دون اتصال) ويكون الإدراج idempotent.
    const id = String(req.body.id || '').trim() || randomUUID();
    const appointment = {
      id,
      serviceId: String(req.body.serviceId || ''),
      serviceName: String(req.body.serviceName || ''),
      serviceNameTranslations: req.body.serviceNameTranslations || {},
      customerId: req.user.id,
      customerName: String(req.body.customerName || ''),
      customerPhone: String(req.body.customerPhone || ''),
      dateTime: Number(req.body.dateTime || Date.now()),
      durationMinutes: Number(req.body.durationMinutes || 30),
      price: Number(req.body.price || 0),
      createdAt: Date.now(),
      notes: String(req.body.notes || ''),
      status: 'pending',
    };
    await query(
      `INSERT INTO appointments
        (id, service_id, service_name, customer_id, customer_name, customer_phone,
         service_name_translations, date_time, duration_minutes, price, created_at, notes, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (id) DO UPDATE SET
         service_id = EXCLUDED.service_id, service_name = EXCLUDED.service_name,
         service_name_translations = EXCLUDED.service_name_translations,
         customer_id = EXCLUDED.customer_id, customer_name = EXCLUDED.customer_name,
         customer_phone = EXCLUDED.customer_phone, date_time = EXCLUDED.date_time,
         duration_minutes = EXCLUDED.duration_minutes, price = EXCLUDED.price,
         notes = EXCLUDED.notes, status = EXCLUDED.status`,
      [
        appointment.id,
        appointment.serviceId,
        appointment.serviceName,
        appointment.customerId,
        appointment.customerName,
        appointment.customerPhone,
        JSON.stringify(appointment.serviceNameTranslations),
        appointment.dateTime,
        appointment.durationMinutes,
        appointment.price,
        appointment.createdAt,
        appointment.notes,
        appointment.status,
      ],
    );
    const rows = await query(
      'SELECT * FROM appointments_numbered WHERE id = $1 LIMIT 1',
      [id],
    );
    return res.status(201).json(mapAppointment(rows[0]));
  } catch (error) {
    return next(error);
  }
});

app.patch('/api/appointments/:id/status', requireAuth, async (req, res, next) => {
  try {
    const status = String(req.body.status || '');
    if (!VALID_STATUSES.includes(status)) return res.status(400).json({ error: 'invalidStatus' });

    const rows = await query(
      'SELECT * FROM appointments_numbered WHERE id = $1 LIMIT 1',
      [req.params.id],
    );
    if (rows.length === 0) return res.status(404).json({ error: 'notFound' });
    if (req.user.role !== 'provider' && String(rows[0].customer_id) !== req.user.id) {
      return res.status(403).json({ error: 'forbidden' });
    }

    await query(
      'UPDATE appointments SET status = $1 WHERE id = $2',
      [status, req.params.id],
    );
    const updated = await query(
      'SELECT * FROM appointments_numbered WHERE id = $1 LIMIT 1',
      [req.params.id],
    );
    return res.json(mapAppointment(updated[0]));
  } catch (error) {
    return next(error);
  }
});

// ---------------------------- معالج الأخطاء ----------------------------

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  console.error('API error:', error.message);
  res.status(500).json({ error: 'serverError' });
});

// الإعلان عن الخادم على الشبكة المحلية عبر mDNS / DNS‑SD (Zeroconf) حتى
// يكتشفه التطبيق تلقائيًا. يعمل محليًا فقط ولا يرفع أي بيانات إلى الإنترنت.
function advertiseOnLan(port) {
  try {
    const os = require('os');
    const { Bonjour } = require('bonjour-service');
    const hostname = os.hostname();
    const host = hostname.endsWith('.local') ? hostname : `${hostname}.local`;
    const bonjour = new Bonjour({}, (error) => {
      console.error('mDNS advertise error:', error.message);
    });
    bonjour.publish({
      name: 'Booking Server',
      type: 'bookingserver',
      protocol: 'tcp',
      host,
      port,
      txt: { api: '/api' },
    });
    console.log(`mDNS advertising _bookingserver._tcp at ${host}:${port}`);
    const shutdown = () => bonjour.unpublishAll(() => bonjour.destroy());
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    console.error('mDNS advertise unavailable:', error.message);
  }
}

// تشغيل محلي (Vercel يستدعي التطبيق مباشرة).
if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  // الاستماع على كل واجهات الشبكة حتى يصل التطبيق من أي شبكة (LAN/Wi‑Fi/Ethernet).
  app.listen(port, '0.0.0.0', () => {
    console.log(`API listening on http://0.0.0.0:${port} (all interfaces)`);
    advertiseOnLan(port);
  });
}

module.exports = app;
