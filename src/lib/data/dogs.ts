/**
 * Dogs, photographs and progress updates.
 *
 * All fundraising figures are computed from confirmed (`completed`) donations
 * only — never from a value stored on the dog record itself.
 */
import { one, q, run } from '@/lib/db'
import type { Dog, DogPhoto, DogStatus, DogUpdate, PublishStatus } from '@/lib/types'
import { newId, now, slugify, uniqueSlug } from './util'

export interface DogFilter {
  search?: string
  status?: DogStatus
  district?: string
  featured?: boolean
  publishedOnly?: boolean
  includeArchived?: boolean
  limit?: number
  offset?: number
  sort?: 'recent' | 'oldest' | 'name'
}

/** Dog row plus its live fundraising figures (UGX). */
export type DogWithProgress = Dog & {
  raised_ugx: number
  donor_count: number
  progress_pct: number
}

interface DogRow extends Dog {
  raised_ugx: number | null
  donor_count: number | null
}

const PROGRESS_SELECT = `
  SELECT d.*,
    COALESCE((
      SELECT SUM(x.amount_ugx) FROM donations x
      WHERE x.dog_id = d.id AND x.status = 'completed'
    ), 0) AS raised_ugx,
    (
      SELECT COUNT(*) FROM donations x
      WHERE x.dog_id = d.id AND x.status = 'completed'
    ) AS donor_count
  FROM dogs d
`

function toDogWithProgress(row: DogRow): DogWithProgress {
  const raised = Number(row.raised_ugx ?? 0)
  const target = Number(row.target_amount ?? 0)
  return {
    ...row,
    raised_ugx: raised,
    donor_count: Number(row.donor_count ?? 0),
    progress_pct: target > 0 ? Math.min(100, Math.round((raised / target) * 100)) : 0,
  }
}

function buildWhere(filter: DogFilter): { where: string; params: unknown[] } {
  const clauses: string[] = []
  const params: unknown[] = []

  if (!filter.includeArchived) clauses.push('d.archived_at IS NULL')
  if (filter.publishedOnly) clauses.push('d.published = 1')
  if (filter.status) {
    clauses.push('d.status = ?')
    params.push(filter.status)
  }
  if (filter.district) {
    clauses.push('LOWER(d.district) = LOWER(?)')
    params.push(filter.district)
  }
  if (filter.featured) clauses.push('d.featured = 1')
  if (filter.search) {
    clauses.push(
      '(LOWER(d.name) LIKE LOWER(?) OR LOWER(COALESCE(d.temp_id, \'\')) LIKE LOWER(?)' +
        ' OR LOWER(COALESCE(d.breed, \'\')) LIKE LOWER(?) OR LOWER(d.location) LIKE LOWER(?))',
    )
    const term = `%${filter.search}%`
    params.push(term, term, term, term)
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  return { where, params }
}

export async function listDogs(filter: DogFilter = {}): Promise<{ items: DogWithProgress[]; total: number }> {
  const { where, params } = buildWhere(filter)
  const sortSql =
    filter.sort === 'name'
      ? 'ORDER BY LOWER(d.name) ASC'
      : filter.sort === 'oldest'
        ? 'ORDER BY d.created_at ASC'
        : 'ORDER BY d.created_at DESC'

  const limit = filter.limit ?? 24
  const offset = filter.offset ?? 0

  const [items, countRow] = await Promise.all([
    q<DogRow>(`${PROGRESS_SELECT} ${where} ${sortSql} LIMIT ? OFFSET ?`, [...params, limit, offset]),
    one<{ total: number }>(`SELECT COUNT(*) AS total FROM dogs d ${where}`, params),
  ])

  return {
    items: items.map(toDogWithProgress),
    total: Number(countRow?.total ?? 0),
  }
}

export async function getDogBySlug(slug: string, opts: { publishedOnly?: boolean } = {}): Promise<DogWithProgress | null> {
  const where = opts.publishedOnly ? 'WHERE d.slug = ? AND d.published = 1 AND d.archived_at IS NULL' : 'WHERE d.slug = ?'
  const row = await one<DogRow>(`${PROGRESS_SELECT} ${where}`, [slug])
  return row ? toDogWithProgress(row) : null
}

export async function getDogById(id: string): Promise<Dog | null> {
  return (await one<Dog>('SELECT * FROM dogs WHERE id = ?', [id])) ?? null
}

export async function listFeaturedDogs(limit = 3): Promise<DogWithProgress[]> {
  const rows = await q<DogRow>(
    `${PROGRESS_SELECT}
     WHERE d.published = 1 AND d.archived_at IS NULL AND d.featured = 1
     ORDER BY d.created_at DESC LIMIT ?`,
    [limit],
  )
  return rows.map(toDogWithProgress)
}

/** Dogs still needing money (published, not rehomed, target not reached). */
export async function listDogsNeedingHelp(limit = 6): Promise<DogWithProgress[]> {
  const rows = await q<DogRow>(
    `${PROGRESS_SELECT}
     WHERE d.published = 1 AND d.archived_at IS NULL
       AND d.status IN ('needs_assistance', 'treating', 'recovering')
     ORDER BY d.created_at DESC
     LIMIT ?`,
    [limit],
  )
  return rows.map(toDogWithProgress)
}

export interface DogInput {
  name: string
  temp_id?: string | null
  breed?: string | null
  sex?: 'male' | 'female' | 'unknown' | null
  age_estimate?: string | null
  location?: string
  district?: string | null
  story?: string
  condition?: string
  assistance_required?: string
  target_amount?: number
  currency?: string
  status: DogStatus
  published?: boolean
  featured?: boolean
  cover_photo_url?: string | null
  intake_date?: string | null
}

export async function createDog(input: DogInput): Promise<Dog> {
  const id = newId()
  const slug = await uniqueSlug(input.name, async (candidate) =>
    Boolean(await one('SELECT 1 FROM dogs WHERE slug = ?', [candidate])),
  )
  const timestamp = now()

  await run(
    `INSERT INTO dogs (id, slug, name, temp_id, breed, sex, age_estimate, location, district,
                       story, condition, assistance_required, target_amount, currency, status,
                       published, featured, cover_photo_url, intake_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      slug,
      input.name,
      input.temp_id ?? null,
      input.breed ?? null,
      input.sex ?? null,
      input.age_estimate ?? null,
      input.location ?? '',
      input.district ?? null,
      input.story ?? '',
      input.condition ?? '',
      input.assistance_required ?? '',
      input.target_amount ?? 0,
      input.currency ?? 'UGX',
      input.status,
      input.published ? 1 : 0,
      input.featured ? 1 : 0,
      input.cover_photo_url ?? null,
      input.intake_date ?? null,
      timestamp,
      timestamp,
    ],
  )

  const created = await getDogById(id)
  if (!created) throw new Error('Failed to create dog record')
  return created
}

export async function updateDog(id: string, input: Partial<DogInput>): Promise<Dog | null> {
  const existing = await getDogById(id)
  if (!existing) return null

  const fields: string[] = []
  const params: unknown[] = []
  const set = (column: string, value: unknown) => {
    fields.push(`${column} = ?`)
    params.push(value)
  }

  if (input.name !== undefined) set('name', input.name)
  if (input.temp_id !== undefined) set('temp_id', input.temp_id)
  if (input.breed !== undefined) set('breed', input.breed)
  if (input.sex !== undefined) set('sex', input.sex)
  if (input.age_estimate !== undefined) set('age_estimate', input.age_estimate)
  if (input.location !== undefined) set('location', input.location)
  if (input.district !== undefined) set('district', input.district)
  if (input.story !== undefined) set('story', input.story)
  if (input.condition !== undefined) set('condition', input.condition)
  if (input.assistance_required !== undefined) set('assistance_required', input.assistance_required)
  if (input.target_amount !== undefined) set('target_amount', input.target_amount)
  if (input.currency !== undefined) set('currency', input.currency)
  if (input.status !== undefined) set('status', input.status)
  if (input.published !== undefined) set('published', input.published ? 1 : 0)
  if (input.featured !== undefined) set('featured', input.featured ? 1 : 0)
  if (input.cover_photo_url !== undefined) set('cover_photo_url', input.cover_photo_url)
  if (input.intake_date !== undefined) set('intake_date', input.intake_date)

  if (fields.length === 0) return existing

  set('updated_at', now())
  params.push(id)
  await run(`UPDATE dogs SET ${fields.join(', ')} WHERE id = ?`, params)
  return getDogById(id)
}

/** Soft-archive a profile so its history and donations are preserved. */
export async function archiveDog(id: string): Promise<void> {
  await run('UPDATE dogs SET archived_at = ?, updated_at = ? WHERE id = ?', [now(), now(), id])
}

export async function restoreDog(id: string): Promise<void> {
  await run('UPDATE dogs SET archived_at = NULL, updated_at = ? WHERE id = ?', [now(), id])
}

// ---------------------------------------------------------------------------
// Photographs
// ---------------------------------------------------------------------------

export async function listDogPhotos(dogId: string): Promise<DogPhoto[]> {
  return q<DogPhoto>(
    'SELECT * FROM dog_photos WHERE dog_id = ? ORDER BY is_cover DESC, sort_order ASC, created_at ASC',
    [dogId],
  )
}

/** Photographs for several dogs in one query (avoids N+1 on listing pages). */
export async function listPhotosForDogs(dogIds: string[]): Promise<Map<string, DogPhoto[]>> {
  const map = new Map<string, DogPhoto[]>()
  if (dogIds.length === 0) return map
  const placeholders = dogIds.map(() => '?').join(', ')
  const rows = await q<DogPhoto>(
    `SELECT * FROM dog_photos WHERE dog_id IN (${placeholders})
     ORDER BY is_cover DESC, sort_order ASC, created_at ASC`,
    dogIds,
  )
  for (const row of rows) {
    const list = map.get(row.dog_id) ?? []
    list.push(row)
    map.set(row.dog_id, list)
  }
  return map
}

export async function addDogPhoto(input: {
  dog_id: string
  url: string
  alt_text?: string
  sort_order?: number
  is_cover?: boolean
}): Promise<DogPhoto> {
  const id = newId()
  if (input.is_cover) {
    await run('UPDATE dog_photos SET is_cover = 0 WHERE dog_id = ?', [input.dog_id])
  }
  await run(
    `INSERT INTO dog_photos (id, dog_id, url, alt_text, sort_order, is_cover, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, input.dog_id, input.url, input.alt_text ?? '', input.sort_order ?? 0, input.is_cover ? 1 : 0, now()],
  )
  const row = await one<DogPhoto>('SELECT * FROM dog_photos WHERE id = ?', [id])
  if (!row) throw new Error('Failed to add photograph')
  return row
}

export async function updateDogPhoto(
  id: string,
  input: { alt_text?: string; sort_order?: number; is_cover?: boolean },
): Promise<void> {
  const photo = await one<DogPhoto>('SELECT * FROM dog_photos WHERE id = ?', [id])
  if (!photo) return
  if (input.is_cover) {
    await run('UPDATE dog_photos SET is_cover = 0 WHERE dog_id = ?', [photo.dog_id])
    await run('UPDATE dog_photos SET is_cover = 1, alt_text = ?, sort_order = ? WHERE id = ?', [
      input.alt_text ?? photo.alt_text,
      input.sort_order ?? photo.sort_order,
      id,
    ])
    return
  }
  await run('UPDATE dog_photos SET alt_text = ?, sort_order = ? WHERE id = ?', [
    input.alt_text ?? photo.alt_text,
    input.sort_order ?? photo.sort_order,
    id,
  ])
}

export async function deleteDogPhoto(id: string): Promise<void> {
  await run('DELETE FROM dog_photos WHERE id = ?', [id])
}

// ---------------------------------------------------------------------------
// Progress updates
// ---------------------------------------------------------------------------

export async function listDogUpdates(dogId: string, opts: { publishedOnly?: boolean } = {}): Promise<DogUpdate[]> {
  const where = opts.publishedOnly
    ? 'WHERE dog_id = ? AND status = \'published\''
    : 'WHERE dog_id = ?'
  return q<DogUpdate>(`SELECT * FROM dog_updates ${where} ORDER BY created_at DESC`, [dogId])
}

export async function listRecentUpdates(limit = 4): Promise<(DogUpdate & { dog_slug: string; dog_name: string })[]> {
  return q<DogUpdate & { dog_slug: string; dog_name: string }>(
    `SELECT u.*, d.slug AS dog_slug, d.name AS dog_name
     FROM dog_updates u
     JOIN dogs d ON d.id = u.dog_id
     WHERE u.status = 'published' AND d.published = 1 AND d.archived_at IS NULL
     ORDER BY u.created_at DESC LIMIT ?`,
    [limit],
  )
}

export async function addDogUpdate(input: {
  dog_id: string
  title: string
  body?: string
  status?: PublishStatus
}): Promise<DogUpdate> {
  const id = newId()
  const timestamp = now()
  await run(
    `INSERT INTO dog_updates (id, dog_id, title, body, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, input.dog_id, input.title, input.body ?? '', input.status ?? 'published', timestamp, timestamp],
  )
  const row = await one<DogUpdate>('SELECT * FROM dog_updates WHERE id = ?', [id])
  if (!row) throw new Error('Failed to add update')
  return row
}

export async function updateDogUpdate(
  id: string,
  input: { title?: string; body?: string; status?: PublishStatus },
): Promise<void> {
  const fields: string[] = []
  const params: unknown[] = []
  if (input.title !== undefined) {
    fields.push('title = ?')
    params.push(input.title)
  }
  if (input.body !== undefined) {
    fields.push('body = ?')
    params.push(input.body)
  }
  if (input.status !== undefined) {
    fields.push('status = ?')
    params.push(input.status)
  }
  if (fields.length === 0) return
  fields.push('updated_at = ?')
  params.push(now(), id)
  await run(`UPDATE dog_updates SET ${fields.join(', ')} WHERE id = ?`, params)
}

export async function deleteDogUpdate(id: string): Promise<void> {
  await run('DELETE FROM dog_updates WHERE id = ?', [id])
}

/** Distinct districts for the public filter dropdown. */
export async function listDistricts(): Promise<string[]> {
  const rows = await q<{ district: string }>(
    `SELECT DISTINCT district FROM dogs
     WHERE archived_at IS NULL AND published = 1 AND district IS NOT NULL AND district <> ''
     ORDER BY district ASC`,
  )
  return rows.map((row) => row.district)
}

/** Export helper: slug uniqueness check used by admin forms. */
export async function slugExists(slug: string): Promise<boolean> {
  return Boolean(await one('SELECT 1 FROM dogs WHERE slug = ?', [slugify(slug)]))
}
