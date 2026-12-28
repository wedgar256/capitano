/** Rescue stories (public articles). */
import { one, q, run } from '@/lib/db'
import type { Story } from '@/lib/types'
import { newId, now, uniqueSlug } from './util'

export interface StoryFilter {
  search?: string
  status?: 'draft' | 'published'
  dogId?: string
  limit?: number
  offset?: number
}

export type StoryWithDog = Story & { dog_slug: string | null; dog_name: string | null }

function buildWhere(filter: StoryFilter): { where: string; params: unknown[] } {
  const clauses: string[] = []
  const params: unknown[] = []
  if (filter.status) {
    clauses.push('s.status = ?')
    params.push(filter.status)
  }
  if (filter.dogId) {
    clauses.push('s.dog_id = ?')
    params.push(filter.dogId)
  }
  if (filter.search) {
    clauses.push('(LOWER(s.title) LIKE LOWER(?) OR LOWER(s.excerpt) LIKE LOWER(?))')
    const term = `%${filter.search}%`
    params.push(term, term)
  }
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

const SELECT_WITH_DOG = `
  SELECT s.*, d.slug AS dog_slug, d.name AS dog_name
  FROM stories s
  LEFT JOIN dogs d ON d.id = s.dog_id
`

export async function listStories(filter: StoryFilter = {}): Promise<{ items: StoryWithDog[]; total: number }> {
  const { where, params } = buildWhere(filter)
  const limit = filter.limit ?? 12
  const offset = filter.offset ?? 0
  const [items, countRow] = await Promise.all([
    q<StoryWithDog>(
      `${SELECT_WITH_DOG} ${where} ORDER BY COALESCE(s.published_at, s.created_at) DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    ),
    one<{ total: number }>(`SELECT COUNT(*) AS total FROM stories s ${where}`, params),
  ])
  return { items, total: Number(countRow?.total ?? 0) }
}

export async function getStoryBySlug(slug: string, opts: { publishedOnly?: boolean } = {}): Promise<StoryWithDog | null> {
  const where = opts.publishedOnly ? "WHERE s.slug = ? AND s.status = 'published'" : 'WHERE s.slug = ?'
  return (await one<StoryWithDog>(`${SELECT_WITH_DOG} ${where}`, [slug])) ?? null
}

export async function getStoryById(id: string): Promise<Story | null> {
  return (await one<Story>('SELECT * FROM stories WHERE id = ?', [id])) ?? null
}

export interface StoryInput {
  title: string
  excerpt?: string
  body?: string
  cover_image?: string | null
  dog_id?: string | null
  status?: 'draft' | 'published'
}

export async function createStory(input: StoryInput): Promise<Story> {
  const id = newId()
  const timestamp = now()
  const slug = await uniqueSlug(input.title, async (candidate) =>
    Boolean(await one('SELECT 1 FROM stories WHERE slug = ?', [candidate])),
  )
  const published = (input.status ?? 'draft') === 'published'
  await run(
    `INSERT INTO stories (id, slug, title, excerpt, body, cover_image, dog_id, status, published_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      slug,
      input.title,
      input.excerpt ?? '',
      input.body ?? '',
      input.cover_image ?? null,
      input.dog_id ?? null,
      input.status ?? 'draft',
      published ? timestamp : null,
      timestamp,
      timestamp,
    ],
  )
  const row = await getStoryById(id)
  if (!row) throw new Error('Failed to create story')
  return row
}

export async function updateStory(id: string, input: Partial<StoryInput>): Promise<Story | null> {
  const existing = await getStoryById(id)
  if (!existing) return null
  const fields: string[] = []
  const params: unknown[] = []
  const set = (column: string, value: unknown) => {
    fields.push(`${column} = ?`)
    params.push(value)
  }
  if (input.title !== undefined) set('title', input.title)
  if (input.excerpt !== undefined) set('excerpt', input.excerpt)
  if (input.body !== undefined) set('body', input.body)
  if (input.cover_image !== undefined) set('cover_image', input.cover_image)
  if (input.dog_id !== undefined) set('dog_id', input.dog_id)
  if (input.status !== undefined) {
    set('status', input.status)
    if (input.status === 'published' && !existing.published_at) set('published_at', now())
  }
  if (fields.length === 0) return existing
  set('updated_at', now())
  params.push(id)
  await run(`UPDATE stories SET ${fields.join(', ')} WHERE id = ?`, params)
  return getStoryById(id)
}

export async function deleteStory(id: string): Promise<void> {
  await run('DELETE FROM stories WHERE id = ?', [id])
}
