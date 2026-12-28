/** Fundraising campaigns and their associated dogs. */
import { one, q, run, tx } from '@/lib/db'
import type { Campaign, CampaignStatus, Dog } from '@/lib/types'
import { newId, now, uniqueSlug } from './util'

export type CampaignWithRaised = Campaign & {
  raised_ugx: number
  donor_count: number
  dog_count: number
  progress_pct: number
}

interface CampaignRow extends Campaign {
  raised_ugx: number | null
  donor_count: number | null
  dog_count: number | null
}

const SELECT_WITH_RAISED = `
  SELECT c.*,
    COALESCE((
      SELECT SUM(x.amount_ugx) FROM donations x
      WHERE x.status = 'completed'
        AND (x.campaign_id = c.id OR (x.campaign_id IS NULL AND x.dog_id IN (
              SELECT dog_id FROM campaign_dogs cd WHERE cd.campaign_id = c.id)))
    ), 0) AS raised_ugx,
    (
      SELECT COUNT(*) FROM donations x
      WHERE x.status = 'completed'
        AND (x.campaign_id = c.id OR (x.campaign_id IS NULL AND x.dog_id IN (
              SELECT dog_id FROM campaign_dogs cd WHERE cd.campaign_id = c.id)))
    ) AS donor_count,
    (SELECT COUNT(*) FROM campaign_dogs cd WHERE cd.campaign_id = c.id) AS dog_count
  FROM campaigns c
`

function toCampaign(row: CampaignRow): CampaignWithRaised {
  const raised = Number(row.raised_ugx ?? 0)
  const goal = Number(row.goal_amount ?? 0)
  return {
    ...row,
    raised_ugx: raised,
    donor_count: Number(row.donor_count ?? 0),
    dog_count: Number(row.dog_count ?? 0),
    progress_pct: goal > 0 ? Math.min(100, Math.round((raised / goal) * 100)) : 0,
  }
}

export async function listCampaigns(filter: {
  status?: CampaignStatus
  limit?: number
  offset?: number
} = {}): Promise<{ items: CampaignWithRaised[]; total: number }> {
  const clauses: string[] = []
  const params: unknown[] = []
  if (filter.status) {
    clauses.push('c.status = ?')
    params.push(filter.status)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const limit = filter.limit ?? 24
  const offset = filter.offset ?? 0
  const [items, countRow] = await Promise.all([
    q<CampaignRow>(
      `${SELECT_WITH_RAISED} ${where} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    ),
    one<{ total: number }>(`SELECT COUNT(*) AS total FROM campaigns c ${where}`, params),
  ])
  return { items: items.map(toCampaign), total: Number(countRow?.total ?? 0) }
}

export async function getCampaignBySlug(
  slug: string,
  opts: { activeOnly?: boolean } = {},
): Promise<CampaignWithRaised | null> {
  const where = opts.activeOnly
    ? "WHERE c.slug = ? AND c.status IN ('active', 'closed')"
    : 'WHERE c.slug = ?'
  const row = await one<CampaignRow>(`${SELECT_WITH_RAISED} ${where}`, [slug])
  return row ? toCampaign(row) : null
}

export async function getCampaignById(id: string): Promise<Campaign | null> {
  return (await one<Campaign>('SELECT * FROM campaigns WHERE id = ?', [id])) ?? null
}

export async function listCampaignDogs(campaignId: string): Promise<Dog[]> {
  return q<Dog>(
    `SELECT d.* FROM dogs d
     JOIN campaign_dogs cd ON cd.dog_id = d.id
     WHERE cd.campaign_id = ? AND d.archived_at IS NULL
     ORDER BY d.created_at DESC`,
    [campaignId],
  )
}

export interface CampaignInput {
  title: string
  description?: string
  goal_amount?: number
  currency?: string
  start_date?: string | null
  end_date?: string | null
  status?: CampaignStatus
  cover_image?: string | null
}

export async function createCampaign(input: CampaignInput): Promise<Campaign> {
  const id = newId()
  const timestamp = now()
  const slug = await uniqueSlug(input.title, async (candidate) =>
    Boolean(await one('SELECT 1 FROM campaigns WHERE slug = ?', [candidate])),
  )
  await run(
    `INSERT INTO campaigns (id, slug, title, description, goal_amount, currency, start_date, end_date,
                            status, cover_image, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      slug,
      input.title,
      input.description ?? '',
      input.goal_amount ?? 0,
      input.currency ?? 'UGX',
      input.start_date ?? null,
      input.end_date ?? null,
      input.status ?? 'draft',
      input.cover_image ?? null,
      timestamp,
      timestamp,
    ],
  )
  const row = await getCampaignById(id)
  if (!row) throw new Error('Failed to create campaign')
  return row
}

export async function updateCampaign(id: string, input: Partial<CampaignInput>): Promise<Campaign | null> {
  const existing = await getCampaignById(id)
  if (!existing) return null
  const fields: string[] = []
  const params: unknown[] = []
  const set = (column: string, value: unknown) => {
    fields.push(`${column} = ?`)
    params.push(value)
  }
  if (input.title !== undefined) set('title', input.title)
  if (input.description !== undefined) set('description', input.description)
  if (input.goal_amount !== undefined) set('goal_amount', input.goal_amount)
  if (input.currency !== undefined) set('currency', input.currency)
  if (input.start_date !== undefined) set('start_date', input.start_date)
  if (input.end_date !== undefined) set('end_date', input.end_date)
  if (input.status !== undefined) set('status', input.status)
  if (input.cover_image !== undefined) set('cover_image', input.cover_image)
  if (fields.length === 0) return existing
  set('updated_at', now())
  params.push(id)
  await run(`UPDATE campaigns SET ${fields.join(', ')} WHERE id = ?`, params)
  return getCampaignById(id)
}

export async function deleteCampaign(id: string): Promise<void> {
  await run('DELETE FROM campaigns WHERE id = ?', [id])
}

/** Replace the campaign's dog membership. */
export async function setCampaignDogs(campaignId: string, dogIds: string[]): Promise<void> {
  await tx(async (t) => {
    await t.run('DELETE FROM campaign_dogs WHERE campaign_id = ?', [campaignId])
    const timestamp = now()
    for (const dogId of dogIds) {
      await t.run(
        'INSERT INTO campaign_dogs (campaign_id, dog_id, added_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        [campaignId, dogId, timestamp],
      )
    }
  })
}
