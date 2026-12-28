/**
 * Default website content.
 *
 * These values are used until an administrator edits them in
 * /admin → Content. Everything here is public content — secrets are never
 * stored in settings (they live in environment variables).
 */

export interface NavLink {
  label: string
  href: string
}

export interface FaqItem {
  question: string
  answer: string
}

export interface Testimonial {
  quote: string
  name: string
  role: string
}

export interface HomeSection {
  key: string
  label: string
}

export interface HowDonationIsUsed {
  title: string
  body: string
}

/** Ordered list of homepage sections; `label` is the admin-facing name. */
export const HOME_SECTIONS: HomeSection[] = [
  { key: 'intro', label: 'Introduction' },
  { key: 'featured', label: 'Featured dogs' },
  { key: 'impact', label: 'Impact figures' },
  { key: 'how', label: 'How donations are used' },
  { key: 'stories', label: 'Rescue stories' },
  { key: 'updates', label: 'Recent updates' },
  { key: 'testimonials', label: 'Testimonials' },
  { key: 'newsletter', label: 'Newsletter signup' },
]

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  // --- Brand ---------------------------------------------------------------
  'brand.name': 'Paws of Hope',
  'brand.tagline': 'Rescue. Rehabilitate. Rehome.',
  'brand.logo_url': '',
  'brand.primary_color': '#1f4d3a',
  'brand.accent_color': '#c2603e',
  'brand.font_heading': 'Fraunces',
  'brand.font_body': 'Inter',

  // --- Homepage ------------------------------------------------------------
  'home.hero_image': '',
  'home.hero_heading': 'Every dog deserves a second chance',
  'home.hero_description':
    'We rescue dogs from cruel and neglectful situations across Uganda, provide veterinary care and nutrition, and find them safe, loving homes — with full transparency about every shilling donated.',
  'home.hero_cta_label': 'Donate now',
  'home.intro_heading': 'Compassion you can account for',
  'home.intro_body':
    'Paws of Hope is a dog rescue initiative operating in Uganda. We document every rescue, publish every expense, and report back to the people who make the work possible. No inflated numbers, no vague promises — just dogs who are getting better because someone cared enough to give.',
  'home.sections': HOME_SECTIONS.map((section) => section.key),
  'home.how_donations_used': [
    {
      title: 'Veterinary treatment',
      body: 'Emergency care, surgery, vaccinations, deworming and ongoing treatment for injured and sick dogs.',
    },
    {
      title: 'Food and nutrition',
      body: 'Daily feeding for dogs in our care while they recover and wait for adoption.',
    },
    {
      title: 'Rescue operations',
      body: 'Transport, safe capture, temporary shelter and follow-up care during rescues.',
    },
    {
      title: 'Recovery and rehoming',
      body: 'Rehabilitation, behaviour support, and vetting of adoptive families before rehoming.',
    },
  ] satisfies HowDonationIsUsed[],

  // --- Navigation ----------------------------------------------------------
  'nav.links': [
    { label: 'Dogs in need', href: '/dogs' },
    { label: 'Our impact', href: '/impact' },
    { label: 'Rescue stories', href: '/stories' },
    { label: 'About us', href: '/about' },
    { label: 'Contact', href: '/contact' },
  ] satisfies NavLink[],

  // --- Footer --------------------------------------------------------------
  'footer.description':
    'A dog rescue and animal-welfare initiative based in Uganda, committed to transparent, accountable care.',
  'footer.socials': {
    facebook: '',
    instagram: '',
    x: '',
    youtube: '',
    tiktok: '',
    linkedin: '',
  },

  // --- Contact -------------------------------------------------------------
  'contact.email': '',
  'contact.phone': '',
  'contact.address': 'Kampala, Uganda',
  'contact.hours': 'Monday – Friday, 9:00 – 17:00 (EAT)',

  // --- About page ----------------------------------------------------------
  'about.mission':
    'To rescue dogs living in poor conditions, restore them to health, and place them in safe, permanent homes — while keeping our supporters fully informed about how every donation is used.',
  'about.objectives': [
    'Rescue dogs from abandonment, abuse and dangerous street conditions',
    'Provide veterinary treatment, nutrition and rehabilitation',
    'Rehome dogs with vetted, caring families',
    'Educate communities about responsible dog ownership',
    'Publish transparent financial reporting for all donations received',
  ],
  'about.body':
    'Paws of Hope began with a single rescue and a simple promise: that the people who give money would always be able to see where it went. Today we coordinate rescues, treatment and rehoming across multiple districts, and we publish our figures from real records — not marketing estimates.',

  // --- Donate page ---------------------------------------------------------
  'donate.description':
    'Your donation goes directly towards veterinary care, food, shelter and rescue operations. You can support a specific dog or contribute to our general rescue fund. Every confirmed donation is recorded and reported on our impact page.',
  'donate.suggested_amounts': {
    UGX: [10000, 25000, 50000, 100000],
    USD: [5, 10, 25, 50],
    EUR: [5, 10, 25, 50],
    GBP: [5, 10, 25, 50],
  },
  'donate.currencies': ['UGX', 'USD', 'EUR', 'GBP'],

  // --- SEO -----------------------------------------------------------------
  'seo.title': 'Paws of Hope — Dog Rescue & Donation Platform (Uganda)',
  'seo.description':
    'Support dog rescue in Uganda. Meet dogs in need, follow their recovery, and donate securely to veterinary care, food and rescue operations with full financial transparency.',
  'seo.og_image': '',
  'seo.keywords': 'dog rescue Uganda, animal welfare, donate dogs, dog adoption Uganda, animal rescue donations',

  // --- Social proof (empty until genuine testimonials exist) ----------------
  'testimonials': [] satisfies Testimonial[],

  // --- FAQ -----------------------------------------------------------------
  'faq': [
    {
      question: 'How do I know my donation was actually used?',
      answer:
        'Every confirmed donation and every expense is recorded in our system. Our impact page publishes totals calculated directly from those records, and administrators cannot edit or delete financial history.',
    },
    {
      question: 'Can I donate to a specific dog?',
      answer:
        'Yes. Open any dog’s profile and choose “Donate to this dog”. Your donation is allocated to that dog’s fundraising target and shown on their profile page.',
    },
    {
      question: 'Which payment methods can I use?',
      answer:
        'We support mobile money and card payments in Uganda, and international card donations. The available options are shown on the donation page before you confirm.',
    },
    {
      question: 'Can I donate anonymously?',
      answer:
        'Yes. Tick the anonymity option when donating. Your name will never be displayed publicly; only the amount and the dog supported are shown.',
    },
    {
      question: 'Do I receive a receipt?',
      answer:
        'If you provide an email address, a receipt is sent once the payment provider confirms the transaction — never before.',
    },
  ] satisfies FaqItem[],

  // --- Testimonials: intentionally empty (no fabricated quotes) ------------
  'updates.heading': 'Latest from the field',
  'updates.description': 'Progress notes, treatment updates and rescue reports as they happen.',
}
