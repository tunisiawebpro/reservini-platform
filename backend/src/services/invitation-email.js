import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char]
  );

const ROLE_LABELS = {
  owner: 'propriétaire',
  manager: 'gestionnaire',
  staff: 'membre de l’équipe',
  kitchen: 'équipe cuisine',
};

export function buildInvitationEmail({ restaurantName, role, invitationUrl }) {
  const name = String(restaurantName)
    .replace(/[\r\n]/g, ' ')
    .trim();
  const safeName = escapeHtml(name);
  const safeUrl = escapeHtml(invitationUrl);
  const roleLabel = ROLE_LABELS[role] ?? 'membre de l’équipe';
  const subject = `Invitation à rejoindre ${name}`;
  const text = [
    `Bonjour,`,
    ``,
    `Vous êtes invité(e) à rejoindre ${name} en tant que ${roleLabel}.`,
    `Pour créer votre compte et accéder à votre espace, ouvrez ce lien :`,
    invitationUrl,
    ``,
    `Ce lien est personnel, à usage unique et expire dans 72 heures.`,
    `Si vous n’attendiez pas cette invitation, vous pouvez ignorer cet email.`,
    ``,
    `L’équipe de ${name}`,
    ``,
    `Propulsé par Reservini`,
  ].join('\n');
  const html = `<!doctype html>
<html lang="fr">
  <body style="margin:0;background:#f4f6fb;color:#172033;font-family:Arial,Helvetica,sans-serif">
    <div style="display:none;max-height:0;overflow:hidden">Votre invitation pour ${safeName}.</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e4e8f0;border-radius:16px">
          <tr><td style="padding:32px">
            <p style="margin:0 0 8px;color:#526078;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase">${safeName} · Espace restaurant</p>
            <h1 style="margin:0 0 16px;font-size:25px;line-height:1.3">Vous êtes invité(e)</h1>
            <p style="margin:0 0 24px;color:#46536a;line-height:1.6">L’administrateur de <strong>${safeName}</strong> vous invite à rejoindre l’équipe comme ${escapeHtml(roleLabel)}. Créez votre compte pour accéder immédiatement à votre espace.</p>
            <p style="margin:0 0 24px">
              <a href="${safeUrl}" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#2563eb;color:#fff;font-weight:700;text-decoration:none">Créer mon compte et rejoindre</a>
            </p>
            <p style="margin:0 0 8px;color:#526078;font-size:13px;line-height:1.6">Le lien est personnel, utilisable une seule fois et valable 72 heures.</p>
            <p style="margin:20px 0 0;color:#526078;font-size:12px;line-height:1.6">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br><a href="${safeUrl}" style="color:#2563eb;overflow-wrap:anywhere">${safeUrl}</a></p>
            <hr style="margin:28px 0;border:0;border-top:1px solid #e4e8f0">
            <p style="margin:0;color:#718096;font-size:12px;line-height:1.6">Si vous n’attendiez pas cette invitation, vous pouvez ignorer cet email.</p>
            <p style="margin:20px 0 0;color:#9aa3b2;font-size:11px;text-align:center">Propulsé par Reservini</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}

export function createInvitationMailer({
  config = env.email,
  createTransport = nodemailer.createTransport,
  logger = console,
  enabled = env.nodeEnv !== 'test',
} = {}) {
  const configured =
    enabled &&
    Boolean(
      config.smtpHost &&
      Number.isInteger(config.smtpPort) &&
      config.smtpPort > 0 &&
      config.smtpPort <= 65535 &&
      config.smtpUser &&
      config.smtpPass &&
      config.from
    );
  let transporter;

  return {
    async send({ to, restaurantName, role, invitationUrl }) {
      if (!configured) return { sent: false, reason: 'not_configured' };

      const email = buildInvitationEmail({ restaurantName, role, invitationUrl });
      try {
        if (!transporter) {
          transporter = createTransport({
            host: config.smtpHost,
            port: config.smtpPort,
            secure: config.smtpPort === 465,
            requireTLS: config.smtpPort !== 465,
            auth: { user: config.smtpUser, pass: config.smtpPass },
          });
        }
        await transporter.sendMail({ from: config.from, to, ...email });
        return { sent: true };
      } catch (error) {
        logger.error('Invitation email delivery failed', {
          code: error?.code ?? 'smtp_error',
          responseCode: error?.responseCode,
        });
        return { sent: false, reason: 'delivery_failed' };
      }
    },
  };
}

export const invitationMailer = createInvitationMailer();
