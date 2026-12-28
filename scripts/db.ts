/**
 * Database CLI
 *
 *   npx tsx scripts/db.ts setup            create tables (sqlite or supabase)
 *   npx tsx scripts/db.ts seed             roles, settings, FX rates, first admin
 *   npx tsx scripts/db.ts demo             optional sample content (development only)
 *   npx tsx scripts/db.ts reset-password   reset an administrator password
 *   npx tsx scripts/db.ts status           show driver + row counts
 *
 * The script loads `.env.local` when present so it uses the same configuration
 * as the application.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

// Load .env.local / .env if present (same precedence as Next.js).
for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) {
    try {
      process.loadEnvFile(file)
    } catch {
      /* ignore malformed env files */
    }
  }
}

const ROOT = process.cwd()

async function main() {
  const command = process.argv[2] ?? 'status'
  const { driverName, getExecutor } = await import('../src/lib/db/index')
  const driver = driverName()

  switch (command) {
    case 'setup':
      await setup(driver)
      break
    case 'seed':
      await getExecutor()
      await seed()
      break
    case 'demo':
      await getExecutor()
      await demo()
      break
    case 'reset-password':
      await getExecutor()
      await resetPassword()
      break
    case 'status':
      await getExecutor()
      await status(driver)
      break
    default:
      console.error(`Unknown command "${command}". Use: setup | seed | demo | reset-password | status`)
      process.exit(1)
  }
}

// ---------------------------------------------------------------------------
// setup
// ---------------------------------------------------------------------------

async function setup(driver: 'sqlite' | 'supabase') {
  if (driver === 'sqlite') {
    const { exec } = await import('../src/lib/db/index')
    const sql = readFileSync(path.join(ROOT, 'db', 'schema.sqlite.sql'), 'utf8')
    await exec(sql)
    console.log('✔ SQLite schema applied (db/schema.sqlite.sql)')
    return
  }

  const { default: postgres } = await import('postgres')
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is required for the supabase driver')
  const client = postgres(url, { prepare: false, onnotice: () => {} })
  const dir = path.join(ROOT, 'supabase', 'migrations')
  const files = readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort()
  for (const file of files) {
    const sql = readFileSync(path.join(dir, file), 'utf8')
    await client.unsafe(sql)
    console.log(`✔ applied ${file}`)
  }
  await client.end({ timeout: 5 })
  console.log('✔ PostgreSQL schema applied')
}

// ---------------------------------------------------------------------------
// seed
// ---------------------------------------------------------------------------

async function seed() {
  const { one, run } = await import('../src/lib/db/index')
  const { ROLE_PERMISSIONS } = await import('../src/lib/auth/permissions')
  const { DEFAULT_SETTINGS, HOME_SECTIONS } = await import('../src/lib/settings/defaults')
  const { hashPassword, generatePassword } = await import('../src/lib/auth/password')
  const { newId, now } = await import('../src/lib/data/util')

  const timestamp = now()

  // 1. Roles ---------------------------------------------------------------
  for (const [key, role] of Object.entries(ROLE_PERMISSIONS)) {
    await run(
      `INSERT INTO roles (key, name, permissions, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET name = excluded.name, permissions = excluded.permissions`,
      [key, role.name, JSON.stringify(role.permissions), timestamp],
    )
  }
  console.log(`✔ ${Object.keys(ROLE_PERMISSIONS).length} roles seeded`)

  // 2. Default settings ----------------------------------------------------
  let settingsCount = 0
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = await one('SELECT 1 FROM settings WHERE key = ?', [key])
    if (existing) continue
    await run('INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)', [
      key,
      JSON.stringify(value),
      timestamp,
      'seed',
    ])
    settingsCount += 1
  }
  // Ensure the homepage section order exists even if defaults change later.
  if (!DEFAULT_SETTINGS['home.sections']) {
    await run('INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', [
      'home.sections',
      JSON.stringify(HOME_SECTIONS.map((section) => section.key)),
      timestamp,
      'seed',
    ])
  }
  console.log(`✔ ${settingsCount} settings seeded (existing values kept)`)

  // 3. FX rates (update these from /admin → Finance before relying on them) -
  const rates: [string, string, number][] = [
    ['USD', 'UGX', 3650],
    ['EUR', 'UGX', 4000],
    ['GBP', 'UGX', 4700],
  ]
  for (const [base, quote, rate] of rates) {
    const existing = await one('SELECT 1 FROM fx_rates WHERE base = ? AND quote = ?', [base, quote])
    if (existing) continue
    await run(
      'INSERT INTO fx_rates (id, base, quote, rate, effective_from, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [newId(), base, quote, rate, timestamp, timestamp],
    )
  }
  console.log('✔ FX rates seeded (USD/EUR/GBP → UGX) — verify current rates in the admin dashboard')

  // 4. First administrator -------------------------------------------------
  const adminCount = await one<{ total: number }>('SELECT COUNT(*) AS total FROM admin_users')
  if (Number(adminCount?.total ?? 0) === 0) {
    const email = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase()
    const password = (process.env.ADMIN_PASSWORD ?? '').trim()
    if (!email || !password) {
      const generated = generatePassword()
      const fallbackEmail = 'admin@localhost'
      await run(
        `INSERT INTO admin_users (id, email, password_hash, name, role_key, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'super_admin', 'active', ?, ?)`,
        [newId(), fallbackEmail, hashPassword(generated), 'Administrator', timestamp, timestamp],
      )
      console.log('✔ First administrator created (no ADMIN_EMAIL/ADMIN_PASSWORD in environment):')
      console.log(`     email:    ${fallbackEmail}`)
      console.log(`     password: ${generated}`)
      console.log('   → change it immediately after signing in, or re-run with ADMIN_EMAIL/ADMIN_PASSWORD set.')
    } else {
      await run(
        `INSERT INTO admin_users (id, email, password_hash, name, role_key, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'super_admin', 'active', ?, ?)`,
        [newId(), email, hashPassword(password), 'Administrator', timestamp, timestamp],
      )
      console.log(`✔ First administrator created: ${email}`)
    }
  } else {
    console.log('• administrator account already exists — skipped')
  }

  console.log('\nSetup complete. Start the app with:  npm run dev')
}

// ---------------------------------------------------------------------------
// demo content (development only — clearly labelled, contains no money records)
// ---------------------------------------------------------------------------

async function demo() {
  const { one, run } = await import('../src/lib/db/index')
  const { createDog, addDogPhoto, addDogUpdate } = await import('../src/lib/data/dogs')
  const { createStory } = await import('../src/lib/data/stories')
  const { createCampaign, setCampaignDogs } = await import('../src/lib/data/campaigns')

  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo content is for local development only.')
  }

  const existing = await one('SELECT 1 FROM settings WHERE key = ?', ['dev.demo_content'])
  if (!existing) {
    await run('INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)', [
      'dev.demo_content',
      JSON.stringify(true),
      new Date().toISOString(),
      'seed',
    ])
  }

  const already = await one<{ total: number }>('SELECT COUNT(*) AS total FROM dogs')
  if (Number(already?.total ?? 0) > 0) {
    console.log('• dogs already exist — demo content skipped (delete data/app.db to start fresh)')
    return
  }

  const dogA = await createDog({
    name: 'Kato',
    temp_id: 'POH-001',
    breed: 'Mixed breed',
    sex: 'male',
    age_estimate: 'About 2 years',
    location: 'Kampala outskirts',
    district: 'Wakiso',
    story:
      'SAMPLE CONTENT — Kato was found tied to a fence with a wire collar that had grown into his neck. He was dehydrated and underweight when our team reached him. This text exists only so the layout can be reviewed; replace it with a real rescue story.',
    condition: 'SAMPLE — deep neck wound, emaciated, dehydrated',
    assistance_required: 'SAMPLE — surgery, antibiotics, six weeks of feeding and follow-up care',
    target_amount: 1200000,
    status: 'treating',
    published: true,
    featured: true,
    intake_date: new Date().toISOString().slice(0, 10),
  })

  const dogB = await createDog({
    name: 'Zawadi',
    temp_id: 'POH-002',
    breed: 'Mixed breed',
    sex: 'female',
    age_estimate: 'About 3 years',
    location: 'Jinja road',
    district: 'Kampala',
    story:
      'SAMPLE CONTENT — Zawadi was hit by a motorcycle and dragged herself into a mechanic workshop, where a volunteer found her. Replace this placeholder with the real story once records are available.',
    condition: 'SAMPLE — fractured hind leg, infection',
    assistance_required: 'SAMPLE — orthopaedic care, physiotherapy, long-term feeding',
    target_amount: 950000,
    status: 'recovering',
    published: true,
    featured: true,
    intake_date: new Date().toISOString().slice(0, 10),
  })

  const dogC = await createDog({
    name: 'Omukama',
    temp_id: 'POH-003',
    breed: 'Local breed',
    sex: 'male',
    age_estimate: 'About 4 years',
    location: 'Entebbe',
    district: 'Wakiso',
    story: 'SAMPLE CONTENT — placeholder profile for layout review.',
    condition: 'SAMPLE — skin condition, underweight',
    assistance_required: 'SAMPLE — medication, nutrition, vaccination',
    target_amount: 600000,
    status: 'needs_assistance',
    published: true,
    featured: false,
    intake_date: new Date().toISOString().slice(0, 10),
  })

  await addDogUpdate({
    dog_id: dogA.id,
    title: 'SAMPLE UPDATE — first week of treatment',
    body: 'Placeholder progress note. Replace with real clinical notes once available.',
  })
  await addDogUpdate({
    dog_id: dogB.id,
    title: 'SAMPLE UPDATE — physiotherapy begins',
    body: 'Placeholder progress note.',
  })

  await createStory({
    title: 'SAMPLE STORY — how a rescue actually happens',
    excerpt: 'Placeholder article used to review the stories layout.',
    body:
      'SAMPLE CONTENT\n\nThis article demonstrates the article layout: photographs, dates, descriptions and progress updates. It contains no real claims and should be replaced or removed before the site goes live.',
    status: 'published',
    dog_id: dogA.id,
  })

  const campaign = await createCampaign({
    title: 'SAMPLE CAMPAIGN — winter veterinary fund',
    description: 'Placeholder campaign used to review the campaign layout. Replace before going live.',
    goal_amount: 5000000,
    status: 'active',
    start_date: new Date().toISOString().slice(0, 10),
  })
  await setCampaignDogs(campaign.id, [dogA.id, dogB.id])

  // Placeholder photo rows so the gallery layout can be reviewed; the admin
  // replaces them with real uploads (empty URL renders the "photo needed" state).
  for (const dog of [dogA, dogB, dogC]) {
    await addDogPhoto({
      dog_id: dog.id,
      url: '',
      alt_text: 'Photograph not yet uploaded',
      is_cover: true,
    })
  }

  console.log('✔ Demo content created (clearly labelled SAMPLE CONTENT in every text field).')
  console.log('  No donations, expenses or statistics were fabricated.')
  console.log('  Remove it with:  rm data/app.db   (then re-run setup + seed)')
}

// ---------------------------------------------------------------------------
// reset-password
// ---------------------------------------------------------------------------

async function resetPassword() {
  const { one, run } = await import('../src/lib/db/index')
  const { hashPassword, generatePassword } = await import('../src/lib/auth/password')

  const email = (process.argv[3] ?? process.env.ADMIN_EMAIL ?? '').trim().toLowerCase()
  if (!email) {
    console.error('Usage: npx tsx scripts/db.ts reset-password <email> [new-password]')
    process.exit(1)
  }
  const admin = await one<{ id: string }>('SELECT id FROM admin_users WHERE lower(email) = lower(?)', [email])
  if (!admin) {
    console.error(`No administrator with email "${email}"`)
    process.exit(1)
  }
  const password = process.argv[3] && process.argv[3] !== email ? process.argv[3] : generatePassword()
  await run('UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?', [
    hashPassword(password),
    new Date().toISOString(),
    admin.id,
  ])
  console.log(`✔ Password reset for ${email}`)
  console.log(`   new password: ${password}`)
}

// ---------------------------------------------------------------------------
// status
// ---------------------------------------------------------------------------

async function status(driver: string) {
  const { one } = await import('../src/lib/db/index')
  const tables = [
    'dogs', 'dog_photos', 'dog_updates', 'stories', 'campaigns', 'donations',
    'payment_transactions', 'expenses', 'contact_messages', 'newsletter_subscribers',
    'admin_users', 'audit_logs', 'settings', 'media',
  ]
  console.log(`driver: ${driver}`)
  if (driver === 'sqlite') console.log(`file:   ${process.env.SQLITE_PATH || 'data/app.db'}`)
  for (const table of tables) {
    try {
      const row = await one<{ total: number }>(`SELECT COUNT(*) AS total FROM ${table}`)
      console.log(`  ${table.padEnd(24)} ${row?.total ?? 0}`)
    } catch (error) {
      console.log(`  ${table.padEnd(24)} error: ${(error as Error).message}`)
    }
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
