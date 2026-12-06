import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInvitationEmail, createInvitationMailer } from '../src/services/invitation-email.js';

const config = {
  smtpHost: 'smtp.gmail.com',
  smtpPort: 587,
  smtpUser: 'platform@gmail.com',
  smtpPass: 'test-app-password',
  from: 'Reservini <platform@gmail.com>',
};

test('builds a French invitation email with escaped restaurant data and an account link', () => {
  const email = buildInvitationEmail({
    restaurantName: 'Café <Vegas>',
    role: 'owner',
    invitationUrl: 'https://reservini.example/invite.html?token=token-value',
  });

  assert.match(email.subject, /Café <Vegas>/);
  assert.doesNotMatch(email.subject, /Reservini/);
  assert.match(email.text, /propriétaire/);
  assert.match(email.text, /L’équipe de Café <Vegas>/);
  assert.match(email.text, /Propulsé par Reservini/);
  assert.match(email.text, /https:\/\/reservini\.example\/invite\.html/);
  assert.match(email.html, /Café &lt;Vegas&gt;/);
  assert.match(email.html, /Propulsé par Reservini/);
  assert.doesNotMatch(email.html, /Reservini · Espace restaurant/);
  assert.match(email.html, /Créer mon compte et rejoindre/);
  assert.match(email.html, /valable 72 heures/);
});

test('does not attempt delivery until Gmail SMTP is configured', async () => {
  let transportCreated = false;
  const mailer = createInvitationMailer({
    config: { ...config, smtpUser: '', smtpPass: '', from: '' },
    createTransport: () => {
      transportCreated = true;
      throw new Error('must not create transport');
    },
    enabled: true,
  });

  const result = await mailer.send({
    to: 'owner@example.com',
    restaurantName: 'Café',
    role: 'owner',
    invitationUrl: 'https://reservini.example/invite',
  });

  assert.deepEqual(result, { sent: false, reason: 'not_configured' });
  assert.equal(transportCreated, false);
});

test('sends the invitation using Gmail SMTP and reports delivery errors', async () => {
  let transportOptions;
  let sentMessage;
  const mailer = createInvitationMailer({
    config,
    createTransport: (options) => {
      transportOptions = options;
      return {
        sendMail: async (message) => {
          sentMessage = message;
        },
      };
    },
    logger: { error() {} },
    enabled: true,
  });

  const result = await mailer.send({
    to: 'owner@example.com',
    restaurantName: 'Café Vegas',
    role: 'owner',
    invitationUrl: 'https://reservini.example/invite?token=sample',
  });

  assert.deepEqual(result, { sent: true });
  assert.equal(transportOptions.host, 'smtp.gmail.com');
  assert.equal(transportOptions.port, 587);
  assert.equal(transportOptions.secure, false);
  assert.equal(sentMessage.to, 'owner@example.com');
  assert.equal(sentMessage.from, config.from);
  assert.match(sentMessage.subject, /Café Vegas/);

  const failingMailer = createInvitationMailer({
    config,
    createTransport: () => ({
      sendMail: async () => {
        throw Object.assign(new Error('SMTP authentication failed'), { code: 'EAUTH' });
      },
    }),
    logger: { error() {} },
    enabled: true,
  });
  assert.deepEqual(
    await failingMailer.send({
      to: 'owner@example.com',
      restaurantName: 'Café Vegas',
      role: 'owner',
      invitationUrl: 'https://reservini.example/invite?token=sample',
    }),
    { sent: false, reason: 'delivery_failed' }
  );
});
