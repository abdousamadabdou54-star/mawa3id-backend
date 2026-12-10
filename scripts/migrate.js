'use strict';

// Applies schema.sql to Neon/PostgreSQL. Usage: npm run migrate
const fs = require('fs');
const path = require('path');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch (_) {
  // Environment variables may be provided by the deployment platform.
}

const { getPool } = require('../lib/db');

async function main() {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
  // نزيل أسطر التعليق أولًا حتى لا تُسقط الجملة التي تليها.
  const withoutComments = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const statements = withoutComments
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);

  const pool = getPool();
  try {
    for (const statement of statements) {
      await pool.query(statement);
    }
    console.log(`Schema applied successfully (${statements.length} statements).`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Schema migration failed:', error.message);
  process.exit(1);
});
