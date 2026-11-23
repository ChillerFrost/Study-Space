// Sends email from a Gmail account (used for password reset codes). Two ways to send:
//
// 1. Gmail API over HTTPS (works everywhere, including Railway Free/Hobby, which block SMTP):
//      GMAIL_USER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN
// 2. Gmail SMTP with an App Password (fine on your own computer and Railway Pro):
//      GMAIL_USER, GMAIL_APP_PASSWORD
//
// If both are set, the Gmail API is used.
import 'dotenv/config';
import nodemailer from 'nodemailer';

export class MailNotConfiguredError extends Error {
  constructor() {
    super('Password reset email is not set up (see the GMAIL_ variables in .env.example)');
    this.name = 'MailNotConfiguredError';
  }
}

const env = process.env;

function gmailApiConfigured() {
  return Boolean(env.GMAIL_USER && env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN);
}

function smtpConfigured() {
  return Boolean(env.GMAIL_USER && env.GMAIL_APP_PASSWORD);
}

export function mailConfigured() {
  return gmailApiConfigured() || smtpConfigured();
}

export function mailMethod() {
  if (gmailApiConfigured()) return 'Gmail API';
  if (smtpConfigured()) return 'Gmail SMTP';
  return null;
}

function message({ to, subject, text, html }) {
  return {
    from: `"${env.MAIL_FROM_NAME || 'Studyspace'}" <${env.GMAIL_USER}>`,
    to,
    subject,
    text,
    html,
  };
}

// ---- Gmail API ----

let cachedToken = null; // { value, expiresAt }

async function gmailAccessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GMAIL_CLIENT_ID,
      client_secret: env.GMAIL_CLIENT_SECRET,
      refresh_token: env.GMAIL_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // invalid_grant usually means the refresh token expired or was revoked: make a new one.
    throw new Error(`Google token request failed: ${data.error ?? res.status} ${data.error_description ?? ''}`.trim());
  }
  cachedToken = { value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cachedToken.value;
}

// Nodemailer builds the email (headers, text + HTML parts) without sending it.
const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });

async function sendWithGmailApi(mail) {
  const { message: raw } = await composer.sendMail(message(mail));
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await gmailAccessToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: raw.toString('base64url') }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(`Gmail API send failed (${res.status}): ${data.error?.message ?? 'unknown error'}`);
  }
}

// ---- Gmail SMTP ----

let smtpTransport = null;

async function sendWithSmtp(mail) {
  smtpTransport ??= nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: env.GMAIL_USER,
      // Google shows app passwords in groups of four with spaces; the spaces aren't part of it.
      pass: env.GMAIL_APP_PASSWORD.replace(/\s+/g, ''),
    },
    // Fail fast instead of hanging when the host blocks SMTP.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
  });
  try {
    await smtpTransport.sendMail(message(mail));
  } catch (error) {
    if (['ETIMEDOUT', 'ECONNREFUSED', 'ESOCKET', 'ECONNECTION'].includes(error.code)) {
      error.message += ' (Could not reach Gmail SMTP. Railway Free/Hobby plans block SMTP; set the Gmail API variables instead.)';
    }
    throw error;
  }
}

export async function sendMail(mail) {
  if (gmailApiConfigured()) return sendWithGmailApi(mail);
  if (smtpConfigured()) return sendWithSmtp(mail);
  throw new MailNotConfiguredError();
}
