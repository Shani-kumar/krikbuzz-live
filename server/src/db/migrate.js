import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import { query } from './index.js';
import { config } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Runs schema DDL and seeds the admin user and the always-live `demo` match.
 */
export async function migrateAndSeed() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  // Strip SQL line comments before splitting statements
  const cleanedSql = schemaSql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  // Execute statements one by one for compatibility with both pg and pg-mem
  const statements = cleanedSql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  for (const stmt of statements) {
    await query(stmt);
  }

  // Seed admin user (M1)
  const existingAdmin = await query('SELECT id FROM users WHERE email = $1', [config.adminEmail]);
  if (existingAdmin.rows.length === 0) {
    const hash = await bcrypt.hash(config.adminPassword, 10);
    await query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      [config.adminEmail, hash, 'Match Admin']
    );
  }

  // Seed always-live `demo` match
  const existingDemo = await query('SELECT id FROM matches WHERE id = $1', ['demo']);
  if (existingDemo.rows.length === 0) {
    await query(
      `INSERT INTO matches (
        id, title, team_a, team_b, team_a_short, team_b_short,
        status, current_innings, max_overs, batting_team, bowling_team
      ) VALUES (
        'demo',
        'India vs Australia · T20 Live Demo',
        'India',
        'Australia',
        'IND',
        'AUS',
        'live',
        1,
        20,
        'India',
        'Australia'
      )
      ON CONFLICT (id) DO NOTHING`
    );
  }
}
