import { createTransport, type Transporter } from 'nodemailer';
import type { Config } from '../config.js';
import type { Database } from '../db/index.js';

export type Channel = 'EMAIL' | 'SMS' | 'WHATSAPP';

export interface OutboxMessage {
  id: number;
  channel: Channel;
  recipient: string;
  template_code: string;
  payload: Record<string, unknown>;
  organization_id: number | null;
  institute_id: number | null;
}

interface Rendered {
  subject: string;
  text: string;
}

let transport: Transporter | null = null;
function mailTransport(config: Config): Transporter {
  if (!config.SMTP_URL) throw new Error('SMTP_URL is not configured');
  transport ??= createTransport(config.SMTP_URL);
  return transport;
}

function invitationLink(config: Config, token: unknown): string {
  const base = config.PUBLIC_APP_URL.replace(/\/$/, '');
  return `${base}/accept-invitation?token=${encodeURIComponent(String(token ?? ''))}`;
}

async function orgName(db: Database, organizationId: number | null): Promise<string> {
  if (!organizationId) return 'ITI SaaS ERP';
  const org = await db.selectFrom('organizations').select('display_name').where('id', '=', organizationId).executeTakeFirst();
  return org?.display_name ?? 'ITI SaaS ERP';
}

/** Human-readable subject and body for one queued message. Templates are deliberately small. */
export async function renderMessage(db: Database, config: Config, message: OutboxMessage): Promise<Rendered> {
  const payload = message.payload ?? {};
  switch (message.template_code) {
    case 'STAFF_INVITATION': {
      const name = await orgName(db, message.organization_id);
      const link = invitationLink(config, payload.token);
      return {
        subject: `Invitation to join ${name}`,
        text: `You have been invited to join ${name} on ITI SaaS ERP.\n\nOpen this link to set your password and sign in:\n${link}\n\nThis link expires in ${config.INVITATION_TTL_HOURS} hours. If you did not expect it, ignore this message.`,
      };
    }
    case 'SUBSCRIPTION_RENEWAL': {
      const name = await orgName(db, message.organization_id);
      const days = payload.days_left ?? '';
      const end = payload.period_end ?? '';
      return {
        subject: `Subscription renewal for ${name}`,
        text: `The subscription for ${name} ends on ${end}${days ? ` (${days} day(s) left)` : ''}.\n\nContact the platform team to renew it.`,
      };
    }
    case 'SUBSCRIPTION_INVOICE': {
      const name = await orgName(db, message.organization_id);
      return {
        subject: `Invoice ${payload.invoice_number} for ${name}`,
        text: `Invoice ${payload.invoice_number} of Rs. ${payload.total} for the ITI SaaS ERP subscription of ${name} is due on ${payload.due_date}.\n\nYou can see and print it after signing in, under Organization.`,
      };
    }
    case 'SUBSCRIPTION_EXPIRED': {
      const name = await orgName(db, message.organization_id);
      return {
        subject: `Subscription ended for ${name}`,
        text: `The subscription for ${name} has ended. Data is safe and can still be read, but changes are blocked until it is renewed.`,
      };
    }
    case 'FEE_DUE': {
      const { institute, name, amount, due_date: due } = payload as Record<string, string>;
      return payload.language === 'en'
        ? { subject: `Fee due at ${institute}`, text: `${institute}: Dear ${name}, your fee of Rs. ${amount} is due${due ? ` (due date ${due})` : ''}. Please pay at the institute office and take a receipt. Ignore this message if you have already paid.` }
        : { subject: `${institute}: फीस बकाया`, text: `${institute}: प्रिय ${name}, आपकी रु. ${amount} फीस बकाया है${due ? ` (देय तिथि ${due})` : ''}। कृपया संस्थान कार्यालय में जमा करें और रसीद लें। यदि जमा कर चुके हैं तो इस संदेश को अनदेखा करें।` };
    }
    case 'COMPLIANCE_DIGEST': {
      const { institute, urgent, others } = payload;
      const link = `${config.PUBLIC_APP_URL.replace(/\/$/, '')}/compliance`;
      return payload.language === 'en'
        ? { subject: `Compliance: ${urgent} urgent at ${institute}`, text: `${institute}: ${urgent} urgent and ${others} other compliance items are due. See the list: ${link}` }
        : { subject: `${institute}: ${urgent} ज़रूरी अनुपालन कार्य`, text: `${institute}: ${urgent} ज़रूरी और ${others} अन्य अनुपालन कार्य बाकी हैं। सूची देखें: ${link}` };
    }
    case 'PASSWORD_RESET': {
      const link = `${config.PUBLIC_APP_URL.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(String(payload.token ?? ''))}`;
      return { subject: 'Reset your password', text: `Open this link to choose a new password:\n${link}\n\nThis link works once and expires in ${config.PASSWORD_RESET_TTL_MINUTES} minutes. If you did not ask for it, ignore this message.` };
    }
    default:
      return {
        subject: `Notification from ITI SaaS ERP (${message.template_code})`,
        text: typeof payload.message === 'string' ? payload.message : JSON.stringify(payload),
      };
  }
}

/** SMS and WhatsApp go to the same gateway. Indian SMS needs a registered (DLT) template, so its variables are sent too. */
async function sendSms(config: Config, message: OutboxMessage, rendered: Rendered): Promise<void> {
  if (!config.SMS_WEBHOOK_URL) throw new Error('SMS_WEBHOOK_URL is not configured');
  const response = await fetch(config.SMS_WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(config.SMS_WEBHOOK_TOKEN ? { authorization: `Bearer ${config.SMS_WEBHOOK_TOKEN}` } : {}),
    },
    body: JSON.stringify({ to: message.recipient, message: rendered.text, channel: message.channel, templateCode: message.template_code, variables: message.payload }),
  });
  if (!response.ok) throw new Error(`SMS gateway returned HTTP ${response.status}`);
}

/** Whether messages of a channel can leave this server at all. */
export function channelConfigured(config: Config, channel: Channel): boolean {
  return config.OUTBOX_DRY_RUN === 'true' || Boolean(channel === 'EMAIL' ? config.SMTP_URL : config.SMS_WEBHOOK_URL);
}

/** Send one message. Throws on any provider failure so the worker can retry. */
export async function deliverMessage(db: Database, config: Config, message: OutboxMessage): Promise<void> {
  const rendered = await renderMessage(db, config, message);
  if (config.OUTBOX_DRY_RUN === 'true') return;

  if (message.channel === 'EMAIL') {
    await mailTransport(config).sendMail({
      from: config.MAIL_FROM,
      to: message.recipient,
      subject: rendered.subject,
      text: rendered.text,
    });
    return;
  }
  if (message.channel === 'SMS' || message.channel === 'WHATSAPP') {
    await sendSms(config, message, rendered);
    return;
  }
  throw new Error(`Unsupported notification channel ${message.channel}`);
}
