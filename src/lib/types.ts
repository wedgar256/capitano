/**
 * Domain types. Rows coming from the database use snake_case exactly as stored;
 * camelCase projections are created explicitly where they improve readability.
 */

export type DogStatus = 'needs_assistance' | 'treating' | 'recovering' | 'recovered' | 'rehomed'
export type DonationStatus = 'pending' | 'completed' | 'failed' | 'cancelled' | 'refunded'
export type CampaignStatus = 'draft' | 'active' | 'paused' | 'closed'
export type ExpenseCategory = 'veterinary' | 'medication' | 'food' | 'transport' | 'shelter' | 'other'
export type PublishStatus = 'draft' | 'published'

export interface Dog {
  id: string
  slug: string
  name: string
  temp_id: string | null
  breed: string | null
  sex: 'male' | 'female' | 'unknown' | null
  age_estimate: string | null
  location: string
  district: string | null
  story: string
  condition: string
  assistance_required: string
  target_amount: number
  currency: string
  status: DogStatus
  published: number
  featured: number
  cover_photo_url: string | null
  intake_date: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
}

export interface DogPhoto {
  id: string
  dog_id: string
  url: string
  alt_text: string
  sort_order: number
  is_cover: number
  created_at: string
}

export interface DogUpdate {
  id: string
  dog_id: string
  title: string
  body: string
  status: PublishStatus
  created_at: string
  updated_at: string
}

export interface Story {
  id: string
  slug: string
  title: string
  excerpt: string
  body: string
  cover_image: string | null
  dog_id: string | null
  status: PublishStatus
  published_at: string | null
  created_at: string
  updated_at: string
}

export interface Campaign {
  id: string
  slug: string
  title: string
  description: string
  goal_amount: number
  currency: string
  start_date: string | null
  end_date: string | null
  status: CampaignStatus
  cover_image: string | null
  created_at: string
  updated_at: string
}

export interface Donation {
  id: string
  reference: string
  dog_id: string | null
  campaign_id: string | null
  amount: number
  currency: string
  amount_ugx: number | null
  fx_rate: number | null
  donor_name: string | null
  donor_email: string | null
  is_anonymous: number
  message: string | null
  status: DonationStatus
  payment_provider: string
  created_at: string
  updated_at: string
  completed_at: string | null
  refunded_at: string | null
  receipt_sent_at: string | null
}

export interface PaymentTransaction {
  id: string
  donation_id: string
  provider: string
  provider_reference: string | null
  provider_transaction_id: string | null
  status: string
  amount: number | null
  currency: string | null
  fee: number
  payload: string | null
  created_at: string
}

export interface Expense {
  id: string
  category: ExpenseCategory
  amount: number
  currency: string
  description: string
  expense_date: string
  dog_id: string | null
  campaign_id: string | null
  recorded_by: string | null
  recorded_by_name: string | null
  amount_ugx: number | null
  fx_rate: number | null
  created_at: string
}

export interface ExpenseReceipt {
  id: string
  expense_id: string
  url: string
  filename: string | null
  mime: string | null
  size: number | null
  created_at: string
}

export interface ContactMessage {
  id: string
  name: string
  email: string
  subject: string
  message: string
  status: 'unread' | 'read' | 'replied'
  created_at: string
  read_at: string | null
}

export interface NewsletterSubscriber {
  id: string
  email: string
  status: 'active' | 'unsubscribed'
  created_at: string
  confirmed_at: string | null
  unsubscribed_at: string | null
}

export interface MediaItem {
  id: string
  storage: 'local' | 'supabase'
  path: string
  url: string
  filename: string | null
  mime: string | null
  size: number | null
  alt_text: string
  uploaded_by: string | null
  created_at: string
}

export interface Role {
  key: string
  name: string
  permissions: string[]
  created_at: string
}

export interface AdminUser {
  id: string
  email: string
  password_hash: string | null
  name: string
  role_key: string
  status: 'active' | 'suspended'
  supabase_user_id: string | null
  last_login_at: string | null
  created_at: string
  updated_at: string
}

export interface AuditLog {
  id: string
  actor_id: string | null
  actor_email: string | null
  action: string
  entity_type: string
  entity_id: string | null
  details: string | null
  ip: string | null
  user_agent: string | null
  created_at: string
}

export interface FxRate {
  id: string
  base: string
  quote: string
  rate: number
  effective_from: string
  created_at: string
}
