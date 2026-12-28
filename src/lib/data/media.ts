/** Media library records for uploaded images. */
import { one, q, run } from '@/lib/db'
import type { MediaItem } from '@/lib/types'
import { newId, now } from './util'

export async function createMedia(input: {
  storage: 'local' | 'supabase'
  path: string
  url: string
  filename?: string
  mime?: string
  size?: number
  alt_text?: string
  uploaded_by?: string | null
}): Promise<MediaItem> {
  const id = newId()
  await run(
    `INSERT INTO media (id, storage, path, url, filename, mime, size, alt_text, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.storage,
      input.path,
      input.url,
      input.filename ?? null,
      input.mime ?? null,
      input.size ?? null,
      input.alt_text ?? '',
      input.uploaded_by ?? null,
      now(),
    ],
  )
  const row = await one<MediaItem>('SELECT * FROM media WHERE id = ?', [id])
  if (!row) throw new Error('Failed to record media')
  return row
}

export async function listMedia(limit = 60): Promise<MediaItem[]> {
  return q<MediaItem>('SELECT * FROM media ORDER BY created_at DESC LIMIT ?', [limit])
}

export async function getMediaById(id: string): Promise<MediaItem | null> {
  return (await one<MediaItem>('SELECT * FROM media WHERE id = ?', [id])) ?? null
}

/**
 * Remove a media record. The physical file removal is handled by the storage
 * adapter; the record is deleted only when the file is gone (or local).
 */
export async function deleteMedia(id: string): Promise<void> {
  await run('DELETE FROM media WHERE id = ?', [id])
}
