/**
 * Personal invite links: a friend scans a code (or taps a link) and Line asks "Add <name>?".
 *
 *   https://<server>/u/<name>      shown as a QR code and sent with the Share button
 *   projectline://add/<name>       what that web page opens inside the app
 *
 * The name is checked against the same rule the server uses for usernames, so nothing else can
 * ride along in a link.
 */

export const INVITE_SCHEME = 'projectline';

const NAME = '[A-Za-z0-9_-]{3,24}';
const INVITE_RE = new RegExp(`^(?:${INVITE_SCHEME}://add/|https?://[^/?#]+/u/)(${NAME})/?(?:[?#].*)?$`, 'i');

export function inviteLink(server: string, username: string): string {
  return `${server.replace(/\/+$/, '')}/u/${encodeURIComponent(username)}`;
}

/** The username inside a Line invite link, or null when the text is anything else. */
export function parseInvite(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = INVITE_RE.exec(url.trim());
  return match ? match[1] : null;
}
