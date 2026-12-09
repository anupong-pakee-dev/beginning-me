import { messages, type Locale } from '../i18n.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Any email provider plugs in behind this interface. */
export interface EmailProvider {
  send(message: EmailMessage): Promise<void>;
}

/** Development: prints emails (including links) to the server log. */
export class ConsoleEmailProvider implements EmailProvider {
  constructor(private log: (msg: string) => void = console.log) {}
  async send(m: EmailMessage) {
    this.log(`\n━━━━ EMAIL to ${m.to} ━━━━\nSubject: ${m.subject}\n\n${m.text}\n━━━━━━━━━━━━━━━━━━━━━━━━\n`);
  }
}

/** Tests: keeps sent emails in memory. */
export class MemoryEmailProvider implements EmailProvider {
  sent: EmailMessage[] = [];
  async send(m: EmailMessage) {
    this.sent.push(m);
  }
  last(to?: string) {
    const list = to ? this.sent.filter((m) => m.to === to) : this.sent;
    return list[list.length - 1];
  }
}

/** Production example using the Resend HTTP API. */
export class ResendEmailProvider implements EmailProvider {
  constructor(
    private apiKey: string,
    private from: string,
  ) {}
  async send(m: EmailMessage) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: this.from, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
    });
    if (!res.ok) throw new Error(`Resend failed: ${res.status} ${await res.text()}`);
  }
}

export type EmailTemplate = 'verifyEmail' | 'resetPassword' | 'passwordChanged';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Builds a localized email with both plain-text and HTML parts. */
export function renderEmail(template: EmailTemplate, locale: Locale, link: string): Omit<EmailMessage, 'to'> {
  const m = messages(locale).email;
  const tpl = m[template];
  const text = [m.greeting, '', tpl.intro, '', `${tpl.cta}: ${link}`, '', m.ignore, '', '— ' + m.signature].join('\n');
  const html = `<!doctype html><html lang="${locale}"><body style="font-family:sans-serif;line-height:1.6;color:#1f2937">
<p>${escapeHtml(m.greeting)}</p>
<p>${escapeHtml(tpl.intro)}</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${escapeHtml(tpl.cta)}</a></p>
<p style="font-size:13px;color:#6b7280">${escapeHtml(m.linkFallback)}<br>${escapeHtml(link)}</p>
<p style="font-size:13px;color:#6b7280">${escapeHtml(m.ignore)}</p>
<p>— ${escapeHtml(m.signature)}</p>
</body></html>`;
  return { subject: tpl.subject, text, html };
}

export class EmailService {
  constructor(
    private provider: EmailProvider,
    private appUrl: string,
  ) {}

  /** `path` is an app route such as `/verify-email?token=...`. */
  async send(to: string, locale: Locale, template: EmailTemplate, path: string) {
    const rendered = renderEmail(template, locale, `${this.appUrl}${path}`);
    await this.provider.send({ to, ...rendered });
  }
}
