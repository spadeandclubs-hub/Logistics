import 'dotenv/config';
import express from 'express';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs/promises';
import fsSync from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface IncomingImagePart {
  mimeType: string;
  data: string;
}

interface StoredUserRecord {
  id: string;
  username: string;
  usernameLower: string;
  fullName: string;
  email?: string;
  position:
    | 'Driver'
    | 'Del. Staff'
    | 'Hybrid'
    | 'Team Leader'
    | 'Supervisor'
    | 'Messenger/Collector';
  role: 'Admin' | 'User';
  passwordHash: string;
  createdAt: string;
}

interface SessionPayload {
  sub: string;
  username: string;
  exp: number;
}

const VALID_TEAM_POSITIONS = [
  'Driver',
  'Del. Staff',
  'Hybrid',
  'Team Leader',
  'Supervisor',
  'Messenger/Collector',
] as const;

const DATA_DIR = path.resolve(__dirname, '.data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SECRET_FILE = path.join(DATA_DIR, '.auth-secret');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

let cachedAuthSecret: string | null = null;
let userWriteQueue: Promise<void> = Promise.resolve();

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function getAuthSecret(): Promise<string> {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim().length >= 16) {
    return process.env.AUTH_SECRET.trim();
  }
  if (cachedAuthSecret) return cachedAuthSecret;

  await ensureDataDir();
  try {
    const existing = (await fs.readFile(SECRET_FILE, 'utf8')).trim();
    if (existing.length >= 32) {
      cachedAuthSecret = existing;
      return existing;
    }
  } catch {
    // generate secret below
  }

  const generated = crypto.randomBytes(32).toString('hex');
  await fs.writeFile(SECRET_FILE, generated, { mode: 0o600 });
  cachedAuthSecret = generated;
  return generated;
}

async function readUsers(): Promise<StoredUserRecord[]> {
  await ensureDataDir();
  try {
    const raw = await fs.readFile(USERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredUserRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeUsers(users: StoredUserRecord[]): Promise<void> {
  await ensureDataDir();
  const tmpFile = `${USERS_FILE}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmpFile, JSON.stringify(users, null, 2), { mode: 0o600 });
  await fs.rename(tmpFile, USERS_FILE);
}

function enqueueUserMutation<T>(task: () => Promise<T>): Promise<T> {
  const next = userWriteQueue.then(task, task);
  userWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = storedHash.split(':');
    if (parts.length !== 2) {
      resolve(false);
      return;
    }
    const [salt, keyHex] = parts;
    const expectedBuffer = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err || derivedKey.length !== expectedBuffer.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(expectedBuffer, derivedKey));
    });
  });
}

async function createSessionToken(user: StoredUserRecord): Promise<string> {
  const secret = await getAuthSecret();
  const payload: SessionPayload = {
    sub: user.id,
    username: user.username,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const secret = await getAuthSecret();
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!payload?.sub || !payload?.exp || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function toPublicUser(record: StoredUserRecord) {
  return {
    id: record.id,
    username: record.username,
    fullName: record.fullName,
    email: record.email,
    position: record.position,
    role: record.role,
    createdAt: record.createdAt,
  };
}

const ADMIN_EMAILS = new Set(['ntilogisticsops@gmail.com', 'spadeandclubs@gmail.com']);
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedFirebaseProjectId: string | null = null;
let cachedGoogleCerts: Record<string, string> = {};
let cachedGoogleCertsExpiresAt = 0;

async function getFirebaseProjectId(): Promise<string> {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  try {
    const raw = await fs.readFile(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed?.projectId) {
      cachedFirebaseProjectId = parsed.projectId;
      return parsed.projectId;
    }
  } catch {
    // ignore
  }
  return process.env.FIREBASE_PROJECT_ID || 'thermal-ridge-9vc14';
}

async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (Date.now() < cachedGoogleCertsExpiresAt && Object.keys(cachedGoogleCerts).length > 0) {
    return cachedGoogleCerts;
  }
  const resp = await fetch(FIREBASE_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google verification certificates (${resp.status}).`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedGoogleCerts = certs;
  cachedGoogleCertsExpiresAt = Date.now() + Math.max(60, maxAgeSec) * 1000;
  return certs;
}

interface VerifiedFirebaseAdmin {
  uid: string;
  email: string;
}

async function verifyFirebaseAdminToken(idToken: string): Promise<VerifiedFirebaseAdmin | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getGoogleSecureTokenCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();

    const sigBuf = Buffer.from(signatureB64, 'base64url');
    if (!verifier.verify(certPem, sigBuf)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
    };

    const projectId = await getFirebaseProjectId();
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;
    if (!payload.exp || payload.exp <= nowSec) return null;

    const emailLower = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    return { uid: payload.sub, email: emailLower };
  } catch (err) {
    console.error('Firebase Admin token verification failed:', err);
    return null;
  }
}

const VALID_DOC_TYPES = ['DR', 'SI', 'CR', 'RR', 'RC', 'LAF', 'AR', 'POR', 'SAR', 'NO DOCS'] as const;
const VALID_REMARKS = [
  'Scheduled',
  'Delivered',
  'Done Pull-out/Pick-up',
  'Done Collection',
  'Done Countering',
  'Done Del. c/o 3rd Party',
  'Done Pick-up c/o Sales/NTI Employee',
  'Done Pick-up c/o Client',
  'Delayed',
] as const;
const VALID_CATEGORIES = [
  'Delivery',
  'Pull-out/Pick-up',
  'Countering',
  'Collection',
  'Del. c/o 3rd Party',
  'Pick-up c/o Sales/NTI Employee',
  'Pick-up c/o Client',
] as const;

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.get('/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.get('/_ah/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.use(express.json({ limit: '30mb' }));

  app.post('/api/auth/register', async (req, res) => {
    try {
      const body = req.body as {
        fullName?: string;
        username?: string;
        position?: string;
        email?: string;
        password?: string;
      };

      const fullName = typeof body?.fullName === 'string' ? body.fullName.trim().toUpperCase() : '';
      const username = typeof body?.username === 'string' ? body.username.trim() : '';
      const position = typeof body?.position === 'string' ? body.position.trim() : 'Driver';
      const email = typeof body?.email === 'string' ? body.email.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';

      if (fullName.length < 2 || fullName.length > 100) {
        return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
      }
      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
        return res.status(400).json({
          error:
            'Username must be 3 to 32 characters and use only letters, numbers, dots, underscores, or hyphens.',
        });
      }
      if (password.length < 6 || password.length > 128) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (email && email.toLowerCase() === 'ntilogisticsops@gmail.com') {
        return res.status(403).json({
          error: 'Administrator email cannot be self-registered. Please use Continue with Google.',
        });
      }
      if (!VALID_TEAM_POSITIONS.includes(position as (typeof VALID_TEAM_POSITIONS)[number])) {
        return res.status(400).json({ error: 'Please select a valid logistics position.' });
      }

      const usernameLower = username.toLowerCase();
      const passwordHash = await hashPassword(password);

      const created = await enqueueUserMutation(async () => {
        const users = await readUsers();
        if (users.some((u) => u.usernameLower === usernameLower)) {
          return { conflict: true as const };
        }

        const record: StoredUserRecord = {
          id: `usr-${crypto.randomUUID()}`,
          username,
          usernameLower,
          fullName,
          email: email || undefined,
          position: position as StoredUserRecord['position'],
          role: 'User',
          passwordHash,
          createdAt: new Date().toISOString(),
        };

        users.push(record);
        await writeUsers(users);
        return { conflict: false as const, record };
      });

      if (created.conflict) {
        return res.status(409).json({ error: 'That username is already registered.' });
      }

      const token = await createSessionToken(created.record);
      return res.status(201).json({
        token,
        user: toPublicUser(created.record),
      });
    } catch (err) {
      console.error('Error in /api/auth/register:', err);
      return res.status(500).json({ error: 'Failed to register user account.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const body = req.body as { username?: string; password?: string };
      const username = typeof body?.username === 'string' ? body.username.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';

      if (!username || !password) {
        return res.status(400).json({ error: 'Please enter both username and password.' });
      }

      const users = await readUsers();
      const identifierLower = username.toLowerCase();
      const user = users.find(
        (u) =>
          u.usernameLower === identifierLower ||
          (u.email && u.email.trim().toLowerCase() === identifierLower)
      );

      if (!user || !(await verifyPassword(password, user.passwordHash))) {
        return res.status(401).json({ error: 'Invalid username/email or password.' });
      }

      const token = await createSessionToken(user);
      return res.json({
        token,
        user: toPublicUser(user),
      });
    } catch (err) {
      console.error('Error in /api/auth/login:', err);
      return res.status(500).json({ error: 'Failed to sign in.' });
    }
  });

  app.get('/api/auth/me', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        return res.status(401).json({ error: 'Authentication required.' });
      }

      const payload = await verifySessionToken(token);
      if (!payload) {
        return res.status(401).json({ error: 'Session expired or invalid.' });
      }

      const users = await readUsers();
      const user = users.find((u) => u.id === payload.sub);
      if (!user) {
        return res.status(401).json({ error: 'Account not found.' });
      }

      return res.json({ user: toPublicUser(user) });
    } catch (err) {
      console.error('Error in /api/auth/me:', err);
      return res.status(500).json({ error: 'Failed to verify session.' });
    }
  });

  app.post('/api/auth/logout', (_req, res) => {
    return res.json({ ok: true });
  });

  app.get('/api/auth/users', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!idToken) {
        return res.status(401).json({ error: 'Admin authentication required.' });
      }
      const admin = await verifyFirebaseAdminToken(idToken);
      if (!admin) {
        return res.status(403).json({ error: 'Admin authorization required.' });
      }

      const users = await readUsers();
      return res.json({ users: users.map(toPublicUser) });
    } catch (err) {
      console.error('Error in GET /api/auth/users:', err);
      return res.status(500).json({ error: 'Failed to load registered users.' });
    }
  });

  app.patch('/api/auth/users/:id', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!idToken) {
        return res.status(401).json({ error: 'Admin authentication required.' });
      }
      const admin = await verifyFirebaseAdminToken(idToken);
      if (!admin) {
        return res.status(403).json({ error: 'Admin authorization required.' });
      }

      const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!targetId) {
        return res.status(400).json({ error: 'User ID is required.' });
      }

      const body = req.body as {
        position?: string;
        fullName?: string;
        email?: string;
      };

      if (
        body.position !== undefined &&
        !VALID_TEAM_POSITIONS.includes(body.position as (typeof VALID_TEAM_POSITIONS)[number])
      ) {
        return res.status(400).json({ error: 'Invalid logistics position specified.' });
      }

      if (body.fullName !== undefined) {
        const trimmedName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
        if (trimmedName.length < 2 || trimmedName.length > 100) {
          return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
        }
      }

      if (body.email !== undefined && typeof body.email === 'string' && body.email.trim()) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) {
          return res.status(400).json({ error: 'Please enter a valid email address.' });
        }
      }

      const updated = await enqueueUserMutation(async () => {
        const users = await readUsers();
        const idx = users.findIndex((u) => u.id === targetId);
        if (idx === -1) return null;

        const existingUser = users[idx];
        const nextUser: StoredUserRecord = {
          ...existingUser,
          position:
            body.position !== undefined
              ? (body.position as StoredUserRecord['position'])
              : existingUser.position,
          fullName:
            body.fullName !== undefined && typeof body.fullName === 'string'
              ? body.fullName.trim()
              : existingUser.fullName,
          email:
            body.email !== undefined
              ? typeof body.email === 'string' && body.email.trim()
                ? body.email.trim()
                : undefined
              : existingUser.email,
        };
        users[idx] = nextUser;
        await writeUsers(users);
        return nextUser;
      });

      if (!updated) {
        return res.status(404).json({ error: 'Registered user account not found.' });
      }

      return res.json({ user: toPublicUser(updated) });
    } catch (err) {
      console.error('Error in PATCH /api/auth/users/:id:', err);
      return res.status(500).json({ error: 'Failed to update registered user.' });
    }
  });

  app.delete('/api/auth/users/:id', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!idToken) {
        return res.status(401).json({ error: 'Admin authentication required.' });
      }
      const admin = await verifyFirebaseAdminToken(idToken);
      if (!admin) {
        return res.status(403).json({ error: 'Admin authorization required.' });
      }

      const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!targetId) {
        return res.status(400).json({ error: 'User ID is required.' });
      }

      await enqueueUserMutation(async () => {
        const users = await readUsers();
        const nextUsers = users.filter((u) => u.id !== targetId);
        if (nextUsers.length !== users.length) {
          await writeUsers(nextUsers);
        }
      });

      return res.json({ ok: true });
    } catch (err) {
      console.error('Error in DELETE /api/auth/users/:id:', err);
      return res.status(500).json({ error: 'Failed to delete registered user.' });
    }
  });

  app.post('/api/parse-manifest', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({
          error:
            'Gemini API key is not configured. Please check GEMINI_API_KEY in Settings > Secrets.',
        });
      }

      const body = req.body as {
        images?: IncomingImagePart[];
        extractedText?: string;
      };

      const images = Array.isArray(body?.images) ? body.images : [];
      const extractedText = typeof body?.extractedText === 'string' ? body.extractedText.trim() : '';

      if (images.length === 0 && !extractedText) {
        return res.status(400).json({
          error: 'No PDF page images or readable text were provided for parsing.',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];

      for (const img of images.slice(0, 8)) {
        if (img && typeof img.data === 'string' && img.data.length > 0) {
          parts.push({
            inlineData: {
              mimeType: img.mimeType || 'image/jpeg',
              data: img.data,
            },
          });
        }
      }

      const promptLines = [
        'Extract all scheduled logistics delivery/pick-up/collection rows and header metadata from this Northgate Technologies, Inc. Delivery Schedule Form or logistics manifest.',
        'Read both printed text and handwritten entries carefully.',
        'Skip completely blank grid rows and table column header rows.',
        'For documents, extract every document code and number (for example "DR# 088766 / SI# 149225 / CR# 14422" becomes 3 entries in documents). If the cell says "NO DOCS", use docType "NO DOCS" with docNumber "N/A"; if blank or N/A, return an empty documents array.',
        'If PO/SO number says N/A or is empty, return "N/A" as orderNumber.',
        'Normalize scheduleDate to YYYY-MM-DD (if blank, return empty string).',
      ];
      if (extractedText) {
        promptLines.push('', 'Additional extracted PDF text for reference:', extractedText);
      }

      parts.push({ text: promptLines.join('\n') });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction: `You are an expert logistics document OCR and dispatch parser for Northgate Technologies, Inc. (NTI).
Extract structured delivery manifest rows accurately from scanned or digital Delivery Schedule Forms, dispatch manifests, and invoices.
Map remarksText to one of: ${VALID_REMARKS.join(', ')}.
- "DONE" on a delivery -> "Delivered"
- "DONE" on a pull-out / pick-up -> "Done Pull-out/Pick-up"
- "DONE" on a collection -> "Done Collection"
- "DONE" on countering -> "Done Countering"
- "DONE" on 3rd party -> "Done Del. c/o 3rd Party"
- "DONE" on sales/NTI pick-up -> "Done Pick-up c/o Sales/NTI Employee"
- "DONE" on client pick-up -> "Done Pick-up c/o Client"
- "TOO MUCH LOAD", "CHANGE COURIER", "RESCHED", "CANCEL", "DELAY" -> "Delayed" (and put the raw reason into delayedReason)
- Empty/pending remarks -> "Scheduled"
Map category to one of: ${VALID_CATEGORIES.join(', ')}.
- Pick-up / Pull-out / POR -> "Pull-out/Pick-up"
- Collection / Give CR / CR# primary -> "Collection"
- Countering -> "Countering"
- 3rd Party -> "Del. c/o 3rd Party"
- Pick-up c/o Sales / Employee -> "Pick-up c/o Sales/NTI Employee"
- Pick-up c/o Client -> "Pick-up c/o Client"
- Delivery -> "Delivery"
Only use valid document codes in documents[].docType: ${VALID_DOC_TYPES.join(', ')}.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scheduleDate: {
                type: Type.STRING,
                description: 'Form date converted to YYYY-MM-DD format, or empty string if missing.',
              },
              driverName: {
                type: Type.STRING,
                description: 'Driver name from the form header, if present.',
              },
              staffName: {
                type: Type.STRING,
                description: 'Delivery staff name from the form header, if present.',
              },
              deliveryVan: {
                type: Type.STRING,
                description: 'Delivery van / plate info from the form header, if present.',
              },
              routes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    companyName: {
                      type: Type.STRING,
                      description: 'Company / client name and location if listed.',
                    },
                    purposeItemDescription: {
                      type: Type.STRING,
                      description: 'Purpose or item description.',
                    },
                    documents: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          docType: {
                            type: Type.STRING,
                            description: 'Document code: DR, SI, CR, RR, RC, LAF, AR, POR, or SAR.',
                          },
                          docNumber: {
                            type: Type.STRING,
                            description: 'Document number without # prefix.',
                          },
                        },
                        required: ['docType', 'docNumber'],
                      },
                    },
                    orderType: {
                      type: Type.STRING,
                      description: 'PO or SO.',
                    },
                    orderNumber: {
                      type: Type.STRING,
                      description: 'PO/SO number, or N/A if written N/A or blank.',
                    },
                    receivedReleasedBy: {
                      type: Type.STRING,
                      description: 'Receiver/releaser name if legible, else empty string.',
                    },
                    remarksRaw: {
                      type: Type.STRING,
                      description: 'Raw remarks text as written on the form.',
                    },
                    normalizedRemark: {
                      type: Type.STRING,
                      description: 'Normalized remark status.',
                    },
                    delayedReason: {
                      type: Type.STRING,
                      description: 'Reason text if delayed/rescheduled/changed courier, else empty string.',
                    },
                    category: {
                      type: Type.STRING,
                      description: 'Route category.',
                    },
                    timeIn: {
                      type: Type.STRING,
                      description: 'Time-in string if recorded, else empty string.',
                    },
                    timeOut: {
                      type: Type.STRING,
                      description: 'Time-out string if recorded, else empty string.',
                    },
                    kmReading: {
                      type: Type.STRING,
                      description: 'KM reading if recorded in the row, else empty string.',
                    },
                  },
                  required: ['companyName', 'purposeItemDescription', 'documents', 'orderType', 'orderNumber', 'normalizedRemark', 'category'],
                },
              },
            },
            required: ['routes'],
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson);
      return res.json(parsed);
    } catch (err: any) {
      console.error('Error in /api/parse-manifest:', err);
      const status = typeof err?.status === 'number' ? err.status : 500;
      return res.status(status).json({
        error: err?.message || 'Failed to analyze manifest PDF with Gemini.',
      });
    }
  });

  const distDir = path.resolve(__dirname, 'dist');
  const hasBuiltDist = fsSync.existsSync(path.join(distDir, 'index.html'));
  const isTsxRuntime = process.execArgv.some((arg) => arg.includes('tsx'));
  const isDevCommand =
    process.env.NODE_ENV === 'development' ||
    process.env.npm_lifecycle_event === 'dev' ||
    isTsxRuntime;
  const shouldServeStatic = hasBuiltDist && !isDevCommand;

  if (!shouldServeStatic) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`NTI Logistics server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
