import { version } from '../../package.json';

/** Who publishes the app, shown in the footer and on the privacy page. */
export const SITE = {
  owner: 'mrnu.developer',
  version,
  /** Shown as a "Contact" link and on the privacy page when set. Leave empty to hide. */
  contactEmail: '',
  /** Date the privacy page was last changed (CE ISO). */
  privacyUpdated: '2026-12-09',
};
