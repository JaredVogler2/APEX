/**
 * Centralized product identity. The creator domain is attribution only: it is linked solely on
 * explicit user interaction and never fetched, embedded or contacted automatically.
 */
export const BRAND = {
  name: 'APEX',
  creator: 'jaredvogler.com',
  creatorUrl: 'https://jaredvogler.com',
  lockup: 'APEX — by jaredvogler.com',
  tagline: 'Get stronger in the time you actually have.',
  description:
    'A local-first adaptive strength coach. Plans that fit your time, tendon work built in, data on your device.',
} as const
