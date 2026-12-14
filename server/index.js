import 'dotenv/config';
import express from 'express';
import compression from 'compression';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Address, Cell, contractAddress, loadStateInit, toNano } from '@ton/core';
import { TonClient } from '@ton/ton';
import { tryParsePublicKey } from './wrappers/wallets-data.js';
import { signVerify } from '@ton/crypto';
import { Telegraf, Markup } from 'telegraf';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.join(__dirname, 'data.json');
// Match Thekiller S2.1: connect through Supabase REST using the existing
// SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY environment variables. No DATABASE_URL
// or direct PostgreSQL connection string is required.
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const hasSupabaseConfig = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
const supabase = createClient(
  SUPABASE_URL || 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY || 'missing-service-role-key',
  { auth: { persistSession: false, autoRefreshToken: false } }
);
function supabaseData(result, action) {
  if (result.error) {
    const error = new Error(`[S7G] ${action}: ${result.error.message || 'Supabase request failed'}`);
    error.code = result.error.code;
    throw error;
  }
  return result.data;
}
const PORT = Number(process.env.PORT || 3000);
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const BOT_USERNAME = String(process.env.BOT_USERNAME || '').replace(/^@/, '').trim();
const BOT_APP_SHORT_NAME = String(process.env.BOT_APP_SHORT_NAME || '').trim();
const DEMO_MODE = String(process.env.DEMO_MODE || 'false').toLowerCase() === 'true';
const ADMIN_SECRET = process.env.ADMIN_SECRET || '';
const WEBAPP_URL = (process.env.WEBAPP_URL || process.env.PUBLIC_URL || 'http://localhost:5173').replace(/\/$/, '');
const PUBLIC_URL = (process.env.PUBLIC_URL || WEBAPP_URL).replace(/\/$/, '');
const APP_DOMAIN = new URL(PUBLIC_URL).host;
const TON_NETWORK = process.env.TON_NETWORK || '-239';
const TONCENTER_API = process.env.TONCENTER_API || 'https://toncenter.com/api/v2/jsonRPC';
const TONCENTER_API_KEY = process.env.TONCENTER_API_KEY || '';
const JETTON_MASTER = process.env.JETTON_MASTER_ADDRESS || 'EQDVgEEjf1_QYrQAwmVAzkgNTsBNRrE9Bmi34bQ5JuztR9WL';
const JETTON_DECIMALS = Math.max(0, Math.min(18, Number(process.env.JETTON_DECIMALS || 9)));
const ACTIVATION_RECEIVER = process.env.ACTIVATION_RECEIVER || 'UQCapNg7UlWkGDCcWIAwFbXBAM1GdGvo9Qai3SdteEc5YGCh';
const ACTIVATION_AMOUNT = process.env.ACTIVATION_AMOUNT_TON || '0.05';
// Official Telegram WalletTg trampoline code hash. It is distinct from standard V5R1.
const WALLET_TG_CODE_HASH = '9149ae51c1e4689710cebf7830297b16acfbadb363a920a537893e7ffeeca768';
const WALLET_TG_SUBWALLET_ID = 0x7FFF7F11;
const MINING_POOL_CAP = Number(process.env.MINING_POOL_CAP || 1_000_000);
const REFERRAL_REWARD = Number(process.env.REFERRAL_REWARD || 100);
const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');

const LEVEL_REWARDS = [500, 550, 600, 650, 700, 800, 900, 1000, 1100, 1200];
const LEVEL_COUNT = LEVEL_REWARDS.length;
const LEVELS_VERSION = 2; // bump to reset saved levels to the defaults below
const LEVEL_STEP = 5000; // S7G that must be held in the wallet for each extra level
function makeLevels() {
  return LEVEL_REWARDS.map((dailyReward, index) => ({ level: index + 1, minBalance: index * LEVEL_STEP, dailyReward }));
}
function syncLevels(settings) {
  if (settings.levelsVersion !== LEVELS_VERSION || !Array.isArray(settings.levels)) { settings.levels = makeLevels(); settings.levelsVersion = LEVELS_VERSION; }
  settings.levels = settings.levels.slice(0, LEVEL_COUNT);
}

const defaultTasks = [
  { id: 'welcome-follow', title: 'Follow S7G updates', description: 'Join the official S7G community channel.', type: 'channel', url: 'https://t.me/', chatId: '', reward: 150, active: false },
  { id: 'share-airdrop', title: 'Share S7G Mining', description: 'Share the S7G Mini App with a friend.', type: 'url', url: 'https://t.me/share/url?url=' + encodeURIComponent(WEBAPP_URL), chatId: '', reward: 100, active: true }
];

// ---------- Supabase / PostgreSQL storage ----------
// The app keeps its working state in memory (as before) and persists only the
// rows that changed, in one transaction, a moment after each save().
const TABLES = {
  users:             { key: 'id',      cols: { data: 'jsonb' } },
  tasks:             { key: 'id',      cols: { position: 'integer', data: 'jsonb' } },
  withdrawals:       { key: 'id',      cols: { user_id: 'text', status: 'text', created_at: 'bigint', data: 'jsonb' } },
  activation_orders: { key: 'id',      cols: { user_id: 'text', status: 'text', created_at: 'bigint', data: 'jsonb' } },
  proof_challenges:  { key: 'user_id', cols: { data: 'jsonb' } },
  app_state:         { key: 'key',     cols: { value: 'jsonb' } },
  audit:             { key: 'id',      cols: { actor: 'text', action: 'text', at: 'bigint', data: 'jsonb' } }
};
const lastSaved = Object.fromEntries(Object.keys(TABLES).map(name => [name, new Map()]));

function snapshotRows() {
  return {
    users: Object.entries(db.users).map(([id, value]) => ({ id: String(id), data: value })),
    tasks: db.tasks.map((value, i) => ({ id: String(value.id), position: i, data: value })),
    withdrawals: db.withdrawals.map(value => ({ id: String(value.id), user_id: String(value.userId), status: String(value.status), created_at: Number(value.createdAt || 0), data: value })),
    activation_orders: Object.entries(db.activationOrders).map(([id, value]) => ({ id: String(id), user_id: String(value.userId), status: String(value.status), created_at: Number(value.createdAt || 0), data: value })),
    proof_challenges: Object.entries(db.proofChallenges).map(([id, value]) => ({ user_id: String(id), data: value })),
    app_state: [{ key: 'settings', value: db.settings }],
    audit: db.audit.slice(0, 1000).map(value => ({ id: String(value.id), actor: String(value.actor), action: String(value.action), at: Number(value.at || 0), data: value }))
  };
}

async function readStore() {
  const settingsRow = supabaseData(
    await supabase.from('app_state').select('value').eq('key', 'settings').maybeSingle(),
    'read settings'
  );
  let data;
  if (settingsRow) {
    const results = await Promise.all([
      supabase.from('users').select('id, data'),
      supabase.from('tasks').select('data').order('position', { ascending: true }),
      supabase.from('withdrawals').select('data').order('created_at', { ascending: false }),
      supabase.from('activation_orders').select('id, data'),
      supabase.from('proof_challenges').select('user_id, data'),
      supabase.from('audit').select('data').order('at', { ascending: false }).limit(1000)
    ]);
    const [users, tasks, withdrawals, orders, challenges, auditRows] = results.map((r, i) =>
      supabaseData(r, `read ${['users', 'tasks', 'withdrawals', 'activation_orders', 'proof_challenges', 'audit'][i]}`)
    );
    data = {
      users: Object.fromEntries((users || []).map(x => [x.id, x.data])),
      tasks: (tasks || []).map(x => x.data),
      withdrawals: (withdrawals || []).map(x => x.data),
      activationOrders: Object.fromEntries((orders || []).map(x => [x.id, x.data])),
      proofChallenges: Object.fromEntries((challenges || []).map(x => [x.user_id, x.data])),
      settings: settingsRow.value,
      audit: (auditRows || []).map(x => x.data)
    };
  } else if (fs.existsSync(DATA_FILE)) {
    // One-time import from the previous JSON storage, if it exists.
    data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } else {
    data = {
      users: {}, tasks: defaultTasks, withdrawals: [], activationOrders: {}, proofChallenges: {},
      settings: {
        miningEnabled: true, miningPoolCap: MINING_POOL_CAP, miningPaid: 0,
        minimumWithdraw: 10000, walletMinimum: 2500,
        activationAmount: ACTIVATION_AMOUNT, activationReceiver: ACTIVATION_RECEIVER,
        referralReward: REFERRAL_REWARD,
        forceSubChannels: process.env.DEFAULT_FORCE_SUB_CHANNEL ? [{ id: 'main-channel', chatId: process.env.DEFAULT_FORCE_SUB_CHANNEL, title: 'S7G Community', url: 'https://t.me/' + process.env.DEFAULT_FORCE_SUB_CHANNEL.replace('@', ''), active: true }] : [],
        levels: makeLevels()
      }, audit: []
    };
  }
  data.users ||= {}; data.tasks ||= defaultTasks; data.withdrawals ||= []; data.activationOrders ||= {};
  data.proofChallenges ||= {}; data.audit ||= []; data.settings ||= {};
  syncLevels(data.settings); data.settings.forceSubChannels ||= [];
  return data;
}

async function writeChanges() {
  const rows = snapshotRows();
  const plan = [];
  for (const [name, def] of Object.entries(TABLES)) {
    const seen = new Map();
    const upserts = [];
    for (const row of rows[name]) {
      const id = row[def.key];
      const sig = JSON.stringify(row);
      seen.set(id, sig);
      if (lastSaved[name].get(id) !== sig) upserts.push(row);
    }
    const deletes = [...lastSaved[name].keys()].filter(id => !seen.has(id));
    if (upserts.length || deletes.length) plan.push({ name, def, upserts, deletes, seen });
  }
  // Supabase REST does not expose a multi-table transaction. Operations are
  // idempotent upserts/deletes; lastSaved advances only after every table succeeds,
  // so a partial failure is safely retried by flush(). Use small batches to avoid
  // request-size limits when the app has many users or audit rows.
  const chunks = (items, size = 100) => {
    const result = [];
    for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
    return result;
  };
  for (const { name, def, upserts, deletes, seen } of plan) {
    for (const batch of chunks(upserts)) {
      supabaseData(await supabase.from(name).upsert(batch, { onConflict: def.key }), `save ${name}`);
    }
    for (const batch of chunks(deletes)) {
      supabaseData(await supabase.from(name).delete().in(def.key, batch), `delete ${name}`);
    }
    lastSaved[name] = seen;
  }
}

let saveTimer = null;
let saving = null;
let saveAgain = false;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; flush().catch(() => {}); }, 150);
}
async function flush() {
  if (!dbReady && !databaseInitializing) return;
  if (saving) { saveAgain = true; return saving; }
  saving = (async () => {
    try {
      do { saveAgain = false; await writeChanges(); } while (saveAgain);
    } catch (error) {
      console.error('Database save failed, retrying in 3s:', error.message);
      setTimeout(save, 3000);
      throw error;
    } finally {
      saving = null;
    }
  })();
  return saving;
}
async function shutdown(signal) {
  console.log(`${signal}: saving data before exit...`);
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (databaseRetryTimer) { clearTimeout(databaseRetryTimer); databaseRetryTimer = null; }
  if (dbReady) { try { await flush(); } catch {} }
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

function makeEmptyStore() {
  const data = {
    users: {}, tasks: defaultTasks, withdrawals: [], activationOrders: {}, proofChallenges: {},
    settings: {
      miningEnabled: true, miningPoolCap: MINING_POOL_CAP, miningPaid: 0,
      minimumWithdraw: 10000, walletMinimum: 2500,
      activationAmount: ACTIVATION_AMOUNT, activationReceiver: ACTIVATION_RECEIVER,
      referralReward: REFERRAL_REWARD,
      forceSubChannels: process.env.DEFAULT_FORCE_SUB_CHANNEL ? [{ id: 'main-channel', chatId: process.env.DEFAULT_FORCE_SUB_CHANNEL, title: 'S7G Community', url: 'https://t.me/' + process.env.DEFAULT_FORCE_SUB_CHANNEL.replace('@', ''), active: true }] : [],
      levels: makeLevels()
    }, audit: []
  };
  syncLevels(data.settings);
  data.settings.forceSubChannels ||= [];
  return data;
}

let db = makeEmptyStore();
let dbReady = false;
let databaseInitializing = false;
let databaseRetryTimer = null;

async function initializeDatabase() {
  if (databaseInitializing || dbReady) return;
  if (!hasSupabaseConfig) {
    console.error('[S7G] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing. Website is online, but app APIs remain disabled until both are configured.');
  } else {
    databaseInitializing = true;
    try {
      // Tables are created once from supabase/schema.sql in Supabase SQL Editor.
      // The service-role client uses the same two environment variables as Thekiller.
      db = await readStore();
      // Persist first-run defaults / a legacy JSON import before enabling writes.
      await flush();
      dbReady = true;
      databaseInitializing = false;
      console.log('[S7G] Supabase REST storage initialized; app APIs are ready.');
      return;
    } catch (error) {
      databaseInitializing = false;
      dbReady = false;
      console.error('[S7G] Database initialization failed; HTTP server stays online. Retrying in 15s:', error?.message || error);
    }
  }
  databaseRetryTimer = setTimeout(initializeDatabase, 15000);
  databaseRetryTimer.unref?.();
}

function audit(actor, action, details = {}) {
  db.audit.unshift({ id: crypto.randomUUID(), actor: String(actor), action, details, at: Date.now() });
  db.audit = db.audit.slice(0, 1000);
}
function newUser(id, telegram = {}) {
  return {
    id: String(id), telegram,
    balance: 0, totalMined: 0, totalWithdrawn: 0,
    wallet: null, walletVerified: false, walletVerifiedAt: null,
    jettonBalance: 0, miningLevel: 1, miningRate: 500,
    activatedAt: null, activationOrderId: null,
    mining: null, tasksDone: [], taskStarts: {},
    referralCode: `S7G${String(id).replace(/[^a-zA-Z0-9]/g, '').slice(-12)}`,
    referredBy: null, referralRewardPaid: false, referrals: 0,
    blocked: false, createdAt: Date.now()
  };
}
function publicUser(user) {
  const { id, telegram, balance, totalMined, totalWithdrawn, wallet, walletVerified, walletVerifiedAt, jettonBalance, miningLevel, miningRate, activatedAt, mining, referralCode, referrals } = user;
  return { id, telegram, balance, totalMined, totalWithdrawn, wallet, walletVerified, walletVerifiedAt, jettonBalance, miningLevel, miningRate, activatedAt, mining, referralCode, referrals, tasksDone: user.tasksDone || [] };
}

function verifyTelegramInitData(initData) {
  if (!BOT_TOKEN) {
    if (DEMO_MODE) return { id: 'demo-10001', first_name: 'S7G Demo', username: 's7g_demo' };
    throw Object.assign(new Error('Telegram bot token is not configured.'), { status: 503 });
  }
  if (!initData || typeof initData !== 'string') throw Object.assign(new Error('Open this app from its Telegram bot.'), { status: 401 });
  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  const authDate = Number(params.get('auth_date') || 0);
  if (!receivedHash || !authDate || Date.now() / 1000 - authDate > 86400 || authDate > Date.now() / 1000 + 60) {
    throw Object.assign(new Error('Telegram session expired. Reopen the Mini App.'), { status: 401 });
  }
  const dataCheck = [...params.entries()].filter(([key]) => key !== 'hash').sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const expected = crypto.createHmac('sha256', secretKey).update(dataCheck).digest('hex');
  const a = Buffer.from(expected, 'hex'); const b = Buffer.from(receivedHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw Object.assign(new Error('Telegram authentication failed.'), { status: 401 });
  let user;
  try { user = JSON.parse(params.get('user') || '{}'); } catch { user = {}; }
  if (!user.id) throw Object.assign(new Error('Telegram user information is missing.'), { status: 401 });
  return user;
}

function auth(req, res, next) {
  try {
    const tgUser = verifyTelegramInitData(req.get('x-telegram-init-data') || '');
    const id = String(tgUser.id);
    if (!db.users[id]) {
      db.users[id] = newUser(id, tgUser);
      const startParam = String(req.get('x-start-param') || '');
      const match = startParam.match(/^ref[_-](.+)$/i);
      if (match && match[1] !== id && db.users[match[1]]) {
        db.users[id].referredBy = match[1];
        db.users[match[1]].referrals = (db.users[match[1]].referrals || 0) + 1;
      }
      audit(id, 'user_created'); save();
    } else {
      db.users[id].telegram = tgUser;
    }
    if (db.users[id].blocked) throw Object.assign(new Error('This account is restricted.'), { status: 403 });
    req.user = db.users[id];
    next();
  } catch (error) {
    res.status(error.status || 401).json({ error: error.message || 'Unauthorized' });
  }
}
function adminAuth(req, res, next) {
  const supplied = Buffer.from(String(req.get('x-admin-secret') || ''));
  const expected = Buffer.from(ADMIN_SECRET);
  if (!ADMIN_SECRET || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ error: 'Invalid admin password.' });
  }
  next();
}

// The JSON store is single-process. Prevent two simultaneous requests from
// claiming the same reward, completing the same task, or opening duplicate payouts.
const userMutationLocks = new Set();
function userMutationLock(req, res, next) {
  const id = String(req.user?.id || '');
  if (!id) return res.status(401).json({ error: 'Authentication required.' });
  if (userMutationLocks.has(id)) return res.status(409).json({ error: 'Another account action is still processing. Try again shortly.' });
  userMutationLocks.add(id);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    userMutationLocks.delete(id);
  };
  res.once('finish', release);
  res.once('close', release);
  next();
}

let tonClient;
function getTonClient() {
  if (!tonClient) tonClient = new TonClient({ endpoint: TONCENTER_API, apiKey: TONCENTER_API_KEY || undefined });
  return tonClient;
}
function rawAddress(value) { return Address.parse(value).toRawString(); }
function formatUnits(raw, decimals = JETTON_DECIMALS) {
  const value = BigInt(raw || '0');
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const fraction = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}
const balanceCache = new Map();
async function getJettonBalance(walletAddress) {
  const rawOwner = rawAddress(walletAddress);
  const cached = balanceCache.get(rawOwner);
  if (cached && Date.now() - cached.at < 15000) return cached.value;
  const url = new URL('https://toncenter.com/api/v3/jetton/wallets');
  url.searchParams.set('owner_address', rawOwner);
  url.searchParams.set('jetton_address', JETTON_MASTER);
  url.searchParams.set('limit', '1');
  const headers = TONCENTER_API_KEY ? { 'X-API-Key': TONCENTER_API_KEY } : {};
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`TON Center balance lookup failed (${response.status}).`);
  const json = await response.json();
  const wallet = (json.jetton_wallets || []).find(item => {
    try { return Address.parse(item.jetton).equals(Address.parse(JETTON_MASTER)) && Address.parse(item.owner).equals(Address.parse(rawOwner)); }
    catch { return false; }
  });
  const raw = wallet?.balance || '0';
  const value = Number(formatUnits(raw));
  if (!Number.isFinite(value)) throw new Error('Invalid Jetton balance returned by TON Center.');
  balanceCache.set(rawOwner, { at: Date.now(), value });
  return value;
}
function levelFor(balance) {
  const levels = [...db.settings.levels].sort((a, b) => a.level - b.level);
  let selected = levels[0] || { level: 1, minBalance: 0, dailyReward: 500 };
  for (const level of levels) if (balance >= Number(level.minBalance)) selected = level;
  const next = levels.find(level => level.level === selected.level + 1);
  return { level: selected.level, rate: Number(selected.dailyReward), nextBalance: next ? Number(next.minBalance) : null, nextLevel: next?.level || null };
}
async function hasRequiredSubscriptions(user) {
  const channels = db.settings.forceSubChannels.filter(channel => channel.active);
  if (!channels.length) return true;
  if (!BOT_TOKEN) return DEMO_MODE;
  for (const channel of channels) {
    const chatId = channel.chatId || channel.id;
    const url = `https://api.telegram.org/bot${BOT_TOKEN}/getChatMember?chat_id=${encodeURIComponent(chatId)}&user_id=${encodeURIComponent(user.id)}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
    const data = await response.json();
    const status = data?.result?.status;
    if (!data.ok || !(['creator', 'administrator', 'member'].includes(status) || status === 'restricted' && data.result?.is_member)) return false;
  }
  return true;
}
async function enforceSubscriptions(req, res) {
  try {
    if (await hasRequiredSubscriptions(req.user)) return true;
    res.status(403).json({ error: 'Join all required Telegram channels before continuing.' });
    return false;
  } catch (error) {
    res.status(502).json({ error: `Could not verify channel memberships: ${error.message}` });
    return false;
  }
}

async function refreshUserBalance(user) {
  if (!user.wallet || !user.walletVerified) return { balance: 0, ...levelFor(0) };
  const balance = await getJettonBalance(user.wallet);
  const tier = levelFor(balance);
  user.jettonBalance = balance;
  user.miningLevel = tier.level;
  user.miningRate = tier.rate;
  save();
  return { balance, ...tier };
}

function proofMessage(address, domain, timestamp, payload) {
  const addr = Address.parse(address);
  const domainBytes = Buffer.from(domain, 'utf8');
  const addressBytes = Buffer.alloc(36);
  addressBytes.writeInt32BE(addr.workChain, 0);
  Buffer.from(addr.hash).copy(addressBytes, 4);
  const domainLength = Buffer.alloc(4); domainLength.writeUInt32LE(domainBytes.length, 0);
  const ts = Buffer.alloc(8); ts.writeBigUInt64LE(BigInt(timestamp), 0);
  return Buffer.concat([Buffer.from('ton-proof-item-v2/', 'utf8'), addressBytes, domainLength, domainBytes, ts, Buffer.from(payload, 'utf8')]);
}

// Telegram's WalletTg keeps the original StateInit/address but can rotate the
// current signing key. The current key must therefore come from the active
// on-chain WalletTg contract, never from the stale StateInit anchor.
async function getWalletTgPublicKey(address) {
  const client = getTonClient();
  const account = await client.getContractState(address);
  if (account.state !== 'active' || !account.code) throw new Error('Telegram wallet is not active on TON mainnet.');
  const codeCells = Cell.fromBoc(account.code);
  if (codeCells.length !== 1 || codeCells[0].hash().toString('hex') !== WALLET_TG_CODE_HASH) {
    throw new Error('Active wallet code is not the official WalletTg contract.');
  }
  const subwalletResult = await client.runMethod(address, 'get_subwallet_id');
  const subwalletId = Number(subwalletResult.stack.readBigNumber());
  if (subwalletId !== WALLET_TG_SUBWALLET_ID) throw new Error('Telegram wallet subwallet ID mismatch.');
  const keyResult = await client.runMethod(address, 'get_public_key');
  const keyValue = keyResult.stack.readBigNumber();
  if (keyValue < 0) throw new Error('WalletTg returned an invalid public key.');
  const keyHex = keyValue.toString(16).padStart(64, '0');
  if (!/^[0-9a-f]{64}$/i.test(keyHex)) throw new Error('WalletTg public key has an invalid length.');
  return Buffer.from(keyHex, 'hex');
}

async function verifyTonProof(user, body) {
  const { address, network, public_key, proof } = body || {};
  if (!address || !proof || typeof proof.signature !== 'string') throw new Error('Missing TON proof fields.');
  if (String(network) !== TON_NETWORK || TON_NETWORK !== '-239') throw new Error('Please connect a TON mainnet wallet.');
  const parsedAddress = Address.parse(address);
  const stateInitBoc = proof.state_init;
  if (!stateInitBoc) throw new Error('Wallet state_init is missing. Reconnect your wallet.');
  const stateCells = Cell.fromBoc(Buffer.from(stateInitBoc, 'base64'));
  if (!stateCells.length) throw new Error('Wallet state_init could not be decoded.');
  const stateInit = loadStateInit(stateCells[0].beginParse());
  const derivedAddress = contractAddress(parsedAddress.workChain, stateInit);
  if (!derivedAddress.equals(parsedAddress)) throw new Error('Wallet state does not match the connected address.');
  const challenge = db.proofChallenges[user.id];
  if (!challenge || challenge.payload !== proof.payload || challenge.expiresAt < Date.now() || challenge.verifying) throw new Error('Proof challenge expired or already used. Reconnect your wallet.');
  const timestamp = Number(proof.timestamp);
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 600) throw new Error('TON proof timestamp is outside the allowed window.');
  const domainBytes = Buffer.from(String(proof.domain?.value || ''), 'utf8');
  if (String(proof.domain?.value || '') !== APP_DOMAIN || Number(proof.domain?.lengthBytes) !== domainBytes.length) throw new Error('TON proof domain does not match this app.');

  // Reserve this nonce before any asynchronous WalletTg RPC calls to prevent replay.
  challenge.verifying = true;
  save();

  // Prefer local parsing for fixed-key standard wallets. WalletTg is handled
  // separately: its anchor key can be stale after rotation, so use the key read
  // from the active, code-hash-checked contract.
  let publicKey = tryParsePublicKey(stateInit);
  if (!publicKey && stateInit.code?.hash().toString('hex') === WALLET_TG_CODE_HASH) {
    publicKey = await getWalletTgPublicKey(parsedAddress);
  }
  if (!publicKey || publicKey.length !== 32) throw new Error('Unsupported wallet contract. Only reviewed TON standard wallets and Telegram WalletTg are accepted.');
  if (public_key !== undefined && (!/^[0-9a-fA-F]{64}$/.test(String(public_key)) || !Buffer.from(String(public_key), 'hex').equals(publicKey))) throw new Error('Wallet public key mismatch.');

  const message = proofMessage(address, proof.domain.value, timestamp, proof.payload);
  const inner = crypto.createHash('sha256').update(message).digest();
  const digest = crypto.createHash('sha256').update(Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from('ton-connect'), inner])).digest();
  const signature = Buffer.from(proof.signature, 'base64');
  if (signature.length !== 64 || !signVerify(digest, signature, publicKey)) throw new Error('TON ownership signature is invalid.');

  delete db.proofChallenges[user.id];
  user.wallet = parsedAddress.toString({ bounceable: false, urlSafe: true });
  user.walletVerified = true;
  user.walletVerifiedAt = Date.now();
  audit(user.id, 'wallet_verified', { wallet: user.wallet });
  save();
  return { wallet: user.wallet, verified: true };
}

function commentFromBody(body) {
  try {
    const slice = body.beginParse();
    if (slice.remainingBits < 32 || slice.loadUint(32) !== 0) return '';
    return slice.loadStringTail();
  } catch { return ''; }
}
async function checkActivationOrder(order) {
  if (!order || order.status !== 'pending') return order?.status || 'missing';
  const receiveAddress = Address.parse(db.settings.activationReceiver || ACTIVATION_RECEIVER);
  const userAddress = Address.parse(order.wallet);
  const transactions = await getTonClient().getTransactions(receiveAddress, { limit: 80 });
  const required = toNano(String(db.settings.activationAmount || ACTIVATION_AMOUNT));
  const found = transactions.find(tx => {
    const inMsg = tx.inMessage;
    if (!inMsg || inMsg.info.type !== 'internal') return false;
    const info = inMsg.info;
    if (!info.src.equals(userAddress) || !info.dest.equals(receiveAddress) || info.value.coins < required) return false;
    if (Number(tx.now || 0) < Math.floor(order.createdAt / 1000) - 120) return false;
    return commentFromBody(inMsg.body) === order.memo;
  });
  if (!found) return 'pending';
  order.status = 'paid';
  order.txHash = found.hash().toString('hex');
  order.paidAt = Date.now();
  const user = db.users[order.userId];
  if (user && !user.activatedAt) {
    user.activatedAt = Date.now();
    user.activationOrderId = order.id;
    audit(user.id, 'activation_paid', { orderId: order.id, txHash: order.txHash });
    if (user.referredBy && !user.referralRewardPaid && db.users[user.referredBy]) {
      const referrer = db.users[user.referredBy];
      referrer.balance += Number(db.settings.referralReward || REFERRAL_REWARD);
      user.referralRewardPaid = true;
      audit(referrer.id, 'referral_reward', { referredUser: user.id, amount: db.settings.referralReward || REFERRAL_REWARD });
    }
  }
  save();
  return 'paid';
}

app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.get('/health', (_req, res) => res.json({ ok: true, app: 'S7G Mining', mode: DEMO_MODE ? 'demo' : 'production', database: dbReady ? 'ready' : 'waiting', time: new Date().toISOString() }));
app.get('/health/ready', (_req, res) => {
  const payload = { ok: dbReady, app: 'S7G Mining', database: dbReady ? 'ready' : 'unavailable' };
  return res.status(dbReady ? 200 : 503).json(payload);
});
app.use('/api', (req, res, next) => {
  if (!dbReady) return res.status(503).json({ ok: false, error: 'database_unavailable', message: 'S7G server is online but Supabase is not ready yet.' });
  next();
});
app.get('/tonconnect-manifest.json', (_req, res) => res.json({ url: PUBLIC_URL, name: 'S7G Mining', iconUrl: `${PUBLIC_URL}/s7g-icon.png`, termsOfUseUrl: `${PUBLIC_URL}/terms`, privacyPolicyUrl: `${PUBLIC_URL}/privacy` }));
app.get('/terms', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'terms.html')));
app.get('/privacy', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'privacy.html')));
app.get('/admin', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'admin.html')));

app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/admin/')) return next();
  auth(req, res, next);
});

app.get('/api/me', async (req, res) => {
  try {
    let chain = { balance: req.user.jettonBalance || 0, ...levelFor(req.user.jettonBalance || 0) };
    if (req.user.walletVerified) chain = await refreshUserBalance(req.user);
    const user = publicUser(req.user);
    res.json({ user, chain, levels: [...db.settings.levels].sort((a, b) => a.level - b.level).slice(0, LEVEL_COUNT).map(level => ({ level: Number(level.level), minBalance: Number(level.minBalance), dailyReward: Number(level.dailyReward) })), settings: { minimumWithdraw: db.settings.minimumWithdraw, walletMinimum: db.settings.walletMinimum, activationAmount: db.settings.activationAmount, activationReceiver: db.settings.activationReceiver, miningEnabled: db.settings.miningEnabled }, tasks: db.tasks.filter(task => task.active), demo: DEMO_MODE });
  } catch (error) { res.status(502).json({ error: error.message }); }
});

app.post('/api/ton-proof/payload', (req, res) => {
  const payload = crypto.randomBytes(24).toString('base64url');
  db.proofChallenges[req.user.id] = { payload, expiresAt: Date.now() + 5 * 60 * 1000 };
  save();
  res.json({ payload, expiresIn: 300 });
});
app.post('/api/ton-proof/verify', userMutationLock, async (req, res) => {
  try { res.json(await verifyTonProof(req.user, req.body)); }
  catch (error) { res.status(400).json({ error: error.message || 'TON proof verification failed.' }); }
});
app.post('/api/wallet/refresh', userMutationLock, async (req, res) => {
  try {
    if (!req.user.walletVerified) return res.status(400).json({ error: 'Connect and verify your wallet first.' });
    const chain = await refreshUserBalance(req.user);
    res.json({ chain, user: publicUser(req.user) });
  } catch (error) { res.status(502).json({ error: error.message }); }
});
app.post('/api/wallet/disconnect', userMutationLock, (req, res) => {
  req.user.wallet = null;
  req.user.walletVerified = false;
  req.user.walletVerifiedAt = null;
  req.user.jettonBalance = 0;
  req.user.miningLevel = 1;
  req.user.miningRate = Number(levelFor(0).rate || 500);
  audit(req.user.id, 'wallet_disconnected');
  save();
  res.json({ ok: true, user: publicUser(req.user) });
});

app.post('/api/activation/order', userMutationLock, async (req, res) => {
  if (DEMO_MODE) return res.status(503).json({ error: 'Demo mode cannot accept real activation payments. Set DEMO_MODE=false for production.' });
  if (!await enforceSubscriptions(req, res)) return;
  if (!req.user.walletVerified || !req.user.wallet) return res.status(400).json({ error: 'Verify your TON wallet first.' });
  if (req.user.activatedAt) return res.json({ activated: true });
  const existing = Object.values(db.activationOrders).find(item => item.userId === req.user.id && item.status === 'pending' && Date.now() - item.createdAt < 24 * 60 * 60 * 1000);
  if (existing) return res.json({ orderId: existing.id, memo: existing.memo, receiver: existing.receiver, amount: existing.amount, status: existing.status });
  const id = crypto.randomUUID();
  const memo = `S7G-ACT-${crypto.randomBytes(10).toString('hex').toUpperCase()}`;
  const order = { id, userId: req.user.id, wallet: req.user.wallet, receiver: db.settings.activationReceiver || ACTIVATION_RECEIVER, amount: String(db.settings.activationAmount || ACTIVATION_AMOUNT), memo, status: 'pending', createdAt: Date.now() };
  db.activationOrders[id] = order; save();
  res.json({ orderId: id, memo, receiver: order.receiver, amount: order.amount, status: order.status });
});
app.get('/api/activation/:id', async (req, res) => {
  const order = db.activationOrders[req.params.id];
  if (!order || order.userId !== req.user.id) return res.status(404).json({ error: 'Activation order not found.' });
  try {
    await checkActivationOrder(order);
    res.json({ status: order.status, txHash: order.txHash || null, activated: Boolean(req.user.activatedAt) });
  } catch (error) { res.status(502).json({ error: `Payment check temporarily unavailable: ${error.message}` }); }
});

app.post('/api/mining/start', userMutationLock, async (req, res) => {
  if (!await enforceSubscriptions(req, res)) return;
  if (!db.settings.miningEnabled) return res.status(503).json({ error: 'Mining is temporarily paused.' });
  if (!req.user.activatedAt) return res.status(403).json({ error: 'Pay the activation fee to unlock mining.' });
  if (!req.user.walletVerified) return res.status(403).json({ error: 'Verify your wallet first.' });
  try { await refreshUserBalance(req.user); } catch (error) { return res.status(502).json({ error: `Could not verify S7G holding before mining: ${error.message}` }); }
  if (req.user.mining?.status === 'running') return res.status(409).json({ error: 'A mining session is already running.' });
  if (Number(db.settings.miningPaid || 0) >= Number(db.settings.miningPoolCap || MINING_POOL_CAP)) return res.status(503).json({ error: 'The mining pool is exhausted.' });
  const rate = Number(req.user.miningRate || 500);
  req.user.mining = { status: 'running', startedAt: Date.now(), endsAt: Date.now() + 24 * 60 * 60 * 1000, reward: rate };
  audit(req.user.id, 'mining_started', { reward: rate }); save();
  res.json({ mining: req.user.mining });
});
app.post('/api/mining/claim', userMutationLock, async (req, res) => {
  if (!await enforceSubscriptions(req, res)) return;
  const session = req.user.mining;
  if (!session || session.status !== 'running') return res.status(400).json({ error: 'There is no active mining session.' });
  if (Date.now() < session.endsAt) return res.status(400).json({ error: 'Mining is not finished yet.' });
  try { await refreshUserBalance(req.user); } catch (error) { return res.status(502).json({ error: `Could not verify token level: ${error.message}` }); }
  const poolLeft = Number(db.settings.miningPoolCap || MINING_POOL_CAP) - Number(db.settings.miningPaid || 0);
  const reward = Math.min(Number(session.reward), Math.max(0, poolLeft));
  if (reward <= 0) return res.status(503).json({ error: 'The mining pool is exhausted.' });
  req.user.balance += reward;
  req.user.totalMined += reward;
  db.settings.miningPaid = Number(db.settings.miningPaid || 0) + reward;
  req.user.mining = { status: 'claimed', reward, claimedAt: Date.now(), startedAt: session.startedAt, endsAt: session.endsAt };
  audit(req.user.id, 'mining_claimed', { reward }); save();
  res.json({ reward, user: publicUser(req.user), poolLeft: Number(db.settings.miningPoolCap) - Number(db.settings.miningPaid) });
});

app.get('/api/subscriptions/status', async (req, res) => {
  const channels = db.settings.forceSubChannels.filter(channel => channel.active);
  if (!channels.length) return res.json({ required: false, complete: true, channels: [] });
  if (!BOT_TOKEN) return res.json({ required: true, complete: DEMO_MODE, channels, notice: 'Configure TELEGRAM_BOT_TOKEN to verify channel memberships.' });
  const checks = await Promise.all(channels.map(async channel => {
    const chatId = channel.chatId || channel.id;
    try {
      const url = `https://api.telegram.org/bot${BOT_TOKEN}/getChatMember?chat_id=${encodeURIComponent(chatId)}&user_id=${encodeURIComponent(req.user.id)}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
      const data = await response.json();
      const status = data?.result?.status;
      return { ...channel, joined: Boolean(data.ok && ['creator', 'administrator', 'member'].includes(status) || status === 'restricted' && data.result?.is_member) };
    } catch { return { ...channel, joined: false }; }
  }));
  res.json({ required: true, complete: checks.every(item => item.joined), channels: checks });
});

app.post('/api/tasks/:id/open', async (req, res) => {
  if (!await enforceSubscriptions(req, res)) return;
  const task = db.tasks.find(item => item.id === req.params.id && item.active);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  req.user.taskStarts[task.id] = Date.now(); save();
  res.json({ ok: true, url: task.url });
});
app.post('/api/tasks/:id/complete', userMutationLock, async (req, res) => {
  if (!await enforceSubscriptions(req, res)) return;
  const task = db.tasks.find(item => item.id === req.params.id && item.active);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  if (req.user.tasksDone.includes(task.id)) return res.status(409).json({ error: 'Task already completed.' });
  if (task.type === 'channel') {
    if (!BOT_TOKEN) return res.status(503).json({ error: 'Channel membership verification requires TELEGRAM_BOT_TOKEN.' });
    const chatId = task.chatId;
    if (!chatId) return res.status(400).json({ error: 'Admin has not configured the channel ID.' });
    const url = `https://api.telegram.org/bot${BOT_TOKEN}/getChatMember?chat_id=${encodeURIComponent(chatId)}&user_id=${encodeURIComponent(req.user.id)}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
    const data = await response.json();
    const status = data?.result?.status;
    if (!data.ok || !(['creator', 'administrator', 'member'].includes(status) || status === 'restricted' && data.result?.is_member)) return res.status(403).json({ error: 'Join the channel first, then verify again.' });
  } else {
    const startedAt = Number(req.user.taskStarts[task.id] || 0);
    if (!startedAt || Date.now() - startedAt < 12000) return res.status(400).json({ error: 'Open the task and wait 12 seconds before claiming.' });
  }
  req.user.tasksDone.push(task.id);
  req.user.balance += Number(task.reward || 0);
  audit(req.user.id, 'task_completed', { taskId: task.id, reward: task.reward }); save();
  res.json({ ok: true, reward: Number(task.reward || 0), user: publicUser(req.user) });
});

app.post('/api/withdrawals', userMutationLock, async (req, res) => {
  if (!await enforceSubscriptions(req, res)) return;
  const amount = Math.floor(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount < Number(db.settings.minimumWithdraw || 10000)) return res.status(400).json({ error: `Minimum withdrawal is ${db.settings.minimumWithdraw || 10000} S7G.` });
  if (!req.user.activatedAt || !req.user.walletVerified || !req.user.wallet) return res.status(403).json({ error: 'Activation and verified wallet are required.' });
  if (req.user.balance < amount) return res.status(400).json({ error: 'Insufficient mined S7G balance.' });
  if (db.withdrawals.some(item => item.userId === req.user.id && item.status === 'pending')) return res.status(409).json({ error: 'You already have a pending withdrawal.' });
  let chainBalance;
  try { chainBalance = await getJettonBalance(req.user.wallet); }
  catch (error) { return res.status(502).json({ error: `Could not verify wallet balance: ${error.message}` }); }
  if (chainBalance < Number(db.settings.walletMinimum || 2500)) return res.status(403).json({ error: `Your connected wallet must hold at least ${db.settings.walletMinimum || 2500} S7G.` });
  const item = { id: crypto.randomUUID(), userId: req.user.id, wallet: req.user.wallet, amount, chainBalance, status: 'pending', createdAt: Date.now() };
  req.user.balance -= amount;
  db.withdrawals.unshift(item); audit(req.user.id, 'withdrawal_requested', { id: item.id, amount }); save();
  res.json({ ok: true, withdrawal: item, user: publicUser(req.user) });
});

app.get('/api/referrals', (req, res) => {
  const inviteLink = `https://t.me/${process.env.BOT_USERNAME || 'YOUR_S7G_BOT'}?startapp=ref_${req.user.id}`;
  res.json({ referrals: req.user.referrals || 0, reward: db.settings.referralReward || REFERRAL_REWARD, link: inviteLink });
});

app.post('/api/admin/login', (req, res) => {
  const supplied = Buffer.from(String(req.body?.secret || ''));
  const expected = Buffer.from(ADMIN_SECRET);
  if (!ADMIN_SECRET || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return res.status(401).json({ error: 'Invalid password.' });
  res.json({ ok: true });
});
app.use('/api/admin', adminAuth);
app.get('/api/admin/overview', (_req, res) => {
  const users = Object.values(db.users);
  res.json({ users: users.length, activated: users.filter(user => user.activatedAt).length, verifiedWallets: users.filter(user => user.walletVerified).length, mined: db.settings.miningPaid || 0, pool: db.settings.miningPoolCap, pendingWithdrawals: db.withdrawals.filter(item => item.status === 'pending').length, pendingActivation: Object.values(db.activationOrders).filter(item => item.status === 'pending').length, usersList: users.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100).map(user => ({ id: user.id, name: user.telegram?.first_name || '', wallet: user.wallet, verified: user.walletVerified, activated: Boolean(user.activatedAt), balance: user.balance, jettonBalance: user.jettonBalance, miningLevel: user.miningLevel, blocked: Boolean(user.blocked), createdAt: user.createdAt })), withdrawals: db.withdrawals.slice(0, 100), activationOrders: Object.values(db.activationOrders).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100), tasks: db.tasks, settings: db.settings, audit: db.audit.slice(0, 100) });
});
app.post('/api/admin/tasks', (req, res) => {
  const { title, description = '', type, url, chatId = '', reward } = req.body || {};
  if (!title || !url || !['channel', 'url'].includes(type) || !Number.isFinite(Number(reward)) || Number(reward) < 0) return res.status(400).json({ error: 'Invalid task fields.' });
  const task = { id: crypto.randomUUID(), title: String(title).slice(0, 90), description: String(description).slice(0, 180), type, url: String(url), chatId: String(chatId), reward: Number(reward), active: true };
  db.tasks.unshift(task); audit('admin', 'task_created', { taskId: task.id }); save(); res.json({ task });
});
app.patch('/api/admin/tasks/:id', (req, res) => {
  const task = db.tasks.find(item => item.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  Object.assign(task, { ...req.body, id: task.id }); audit('admin', 'task_updated', { taskId: task.id }); save(); res.json({ task });
});
app.delete('/api/admin/tasks/:id', (req, res) => {
  db.tasks = db.tasks.filter(item => item.id !== req.params.id); audit('admin', 'task_deleted', { taskId: req.params.id }); save(); res.json({ ok: true });
});
app.patch('/api/admin/settings', (req, res) => {
  const allowed = ['miningEnabled', 'miningPoolCap', 'minimumWithdraw', 'walletMinimum', 'activationAmount', 'activationReceiver', 'referralReward', 'forceSubChannels', 'levels'];
  for (const key of allowed) if (key in (req.body || {})) db.settings[key] = req.body[key];
  if (Array.isArray(db.settings.levels)) db.settings.levels = db.settings.levels.slice(0, LEVEL_COUNT).map((item, index) => ({ level: index + 1, minBalance: Math.max(0, Number(item.minBalance) || 0), dailyReward: Math.max(0, Number(item.dailyReward) || 0) }));
  audit('admin', 'settings_updated', { keys: Object.keys(req.body || {}) }); save(); res.json({ settings: db.settings });
});

// ---------- Admin broadcast (Telegram bot messages to all users) ----------
let botRef = null;
let broadcastJob = null;
const BC_RATE_MS = 60; // ~16 msgs/sec, safely under Telegram's ~30/sec limit
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function broadcastAudience(kind) {
  return Object.values(db.users).filter(u => {
    if (u.blocked || u.botBlocked) return false;
    if (!/^\d{3,}$/.test(String(u.id))) return false;
    if (kind === 'activated') return !!u.activatedAt;
    if (kind === 'inactive') return !u.activatedAt;
    if (kind === 'verified') return !!u.walletVerified;
    return true;
  });
}
function buildBroadcastExtra(job) {
  const extra = { parse_mode: 'HTML', link_preview_options: { is_disabled: true } };
  let button = null;
  if (job.buttonMode === 'app') button = miniAppButton(job.buttonText || 'Open');
  else if (job.buttonMode === 'url') button = Markup.button.url(job.buttonText, job.buttonUrl);
  if (button) extra.reply_markup = Markup.inlineKeyboard([[button]]).reply_markup;
  return extra;
}
async function sendBroadcastTo(chatId, job) {
  const extra = buildBroadcastExtra(job);
  const call = () => job.imageUrl
    ? botRef.telegram.sendPhoto(chatId, job.imageUrl, { caption: job.text, ...extra })
    : botRef.telegram.sendMessage(chatId, job.text, extra);
  try { return await call(); }
  catch (error) {
    const wait = Number(error?.response?.parameters?.retry_after || 0);
    if (error?.response?.error_code === 429 && wait) { await sleep((wait + 1) * 1000); return call(); }
    throw error;
  }
}
function parseBroadcastBody(body) {
  const text = String(body.text || '').trim();
  const imageUrl = String(body.imageUrl || '').trim();
  const buttonMode = ['url', 'app'].includes(body.buttonMode) ? body.buttonMode : 'none';
  const buttonText = String(body.buttonText || '').trim().slice(0, 64);
  const buttonUrl = String(body.buttonUrl || '').trim();
  if (!text) throw new Error('Message text is required.');
  if (text.length > (imageUrl ? 1000 : 3800)) throw new Error(imageUrl ? 'With an image the text must be 1000 characters or fewer.' : 'Text is too long (3800 characters max).');
  if (imageUrl && !/^https:\/\/\S+$/i.test(imageUrl)) throw new Error('Image link must be a direct https URL.');
  if (buttonMode !== 'none' && !buttonText) throw new Error('Button text is required.');
  if (buttonMode === 'url' && !/^https?:\/\/\S+$/i.test(buttonUrl)) throw new Error('Button link must start with https://');
  const audience = ['all', 'activated', 'inactive', 'verified'].includes(body.audience) ? body.audience : 'all';
  return { text, imageUrl, buttonMode, buttonText, buttonUrl, audience };
}
function broadcastPublic(job) {
  if (!job) return null;
  const { id, status, total, sent, failed, unreachable, startedAt, finishedAt, error, audience } = job;
  return { id, status, total, sent, failed, unreachable, startedAt, finishedAt, error: error || null, audience };
}
async function runBroadcast(job, recipients) {
  for (const user of recipients) {
    if (job.cancel) { job.status = 'cancelled'; break; }
    try {
      await sendBroadcastTo(user.id, job);
      job.sent++;
    } catch (error) {
      const code = error?.response?.error_code;
      const desc = String(error?.response?.description || error.message || '');
      if (/can't parse entities|wrong file identifier|failed to get HTTP URL content|wrong type of the web page content|IMAGE_PROCESS_FAILED/i.test(desc) && job.sent === 0 && job.failed + job.unreachable === 0) {
        job.status = 'failed'; job.error = desc; break; // bad content: stop on the very first message
      }
      if (code === 403 || /chat not found|user is deactivated|bot was blocked/i.test(desc)) { user.botBlocked = true; job.unreachable++; }
      else job.failed++;
    }
    if ((job.sent + job.failed + job.unreachable) % 50 === 0) save();
    await sleep(BC_RATE_MS);
  }
  if (job.status === 'running') job.status = 'done';
  job.finishedAt = Date.now();
  audit('admin', 'broadcast_finished', { id: job.id, status: job.status, sent: job.sent, failed: job.failed, unreachable: job.unreachable, total: job.total });
  save();
}
app.get('/api/admin/broadcast', (_req, res) => {
  res.json({
    botReady: !!botRef,
    job: broadcastPublic(broadcastJob),
    audience: { all: broadcastAudience('all').length, activated: broadcastAudience('activated').length, inactive: broadcastAudience('inactive').length, verified: broadcastAudience('verified').length }
  });
});
app.post('/api/admin/broadcast', async (req, res) => {
  if (!botRef) return res.status(503).json({ error: 'The Telegram bot is not running (check TELEGRAM_BOT_TOKEN).' });
  let job;
  try { job = parseBroadcastBody(req.body || {}); } catch (error) { return res.status(400).json({ error: error.message }); }
  if (req.body?.mode === 'test') {
    const testId = String(req.body.testId || '').trim();
    if (!/^\d{3,}$/.test(testId)) return res.status(400).json({ error: 'Enter your numeric Telegram ID for a test message.' });
    try { await sendBroadcastTo(testId, job); } catch (error) { return res.status(400).json({ error: String(error?.response?.description || error.message) }); }
    audit('admin', 'broadcast_test', { testId });
    return res.json({ ok: true });
  }
  if (req.body?.confirm !== true) return res.status(400).json({ error: 'Confirmation required.' });
  if (broadcastJob && broadcastJob.status === 'running') return res.status(409).json({ error: 'A broadcast is already running.' });
  const recipients = broadcastAudience(job.audience);
  if (!recipients.length) return res.status(400).json({ error: 'No recipients for this audience.' });
  broadcastJob = { ...job, id: crypto.randomUUID(), status: 'running', total: recipients.length, sent: 0, failed: 0, unreachable: 0, startedAt: Date.now(), finishedAt: null, cancel: false, error: null };
  audit('admin', 'broadcast_started', { id: broadcastJob.id, total: recipients.length, audience: job.audience, preview: job.text.slice(0, 80) });
  save();
  runBroadcast(broadcastJob, recipients).catch(error => { broadcastJob.status = 'failed'; broadcastJob.error = error.message; broadcastJob.finishedAt = Date.now(); });
  res.json({ ok: true, job: broadcastPublic(broadcastJob) });
});
app.post('/api/admin/broadcast/cancel', (_req, res) => {
  if (broadcastJob && broadcastJob.status === 'running') broadcastJob.cancel = true;
  res.json({ ok: true, job: broadcastPublic(broadcastJob) });
});

app.patch('/api/admin/users/:id', (req, res) => {
  const user = db.users[req.params.id];
  if (!user) return res.status(404).json({ error: 'User not found.' });
  if (typeof req.body?.blocked === 'boolean') user.blocked = req.body.blocked;
  if (Number.isFinite(Number(req.body?.adjustment)) && req.body.adjustment !== undefined) user.balance += Number(req.body.adjustment);
  audit('admin', 'user_updated', { userId: user.id, fields: req.body }); save(); res.json({ user: publicUser(user) });
});
app.post('/api/admin/withdrawals/:id/decision', (req, res) => {
  const item = db.withdrawals.find(row => row.id === req.params.id);
  if (!item || item.status !== 'pending') return res.status(404).json({ error: 'Pending withdrawal not found.' });
  const decision = req.body?.decision;
  if (!['paid', 'rejected'].includes(decision)) return res.status(400).json({ error: 'Decision must be paid or rejected.' });
  const txHash = String(req.body?.txHash || '').trim().slice(0, 160);
  if (decision === 'paid' && !txHash) return res.status(400).json({ error: 'A real on-chain transaction hash is required before marking a withdrawal as paid.' });
  const user = db.users[item.userId];
  if (decision === 'rejected' && user) user.balance += item.amount;
  item.status = decision; item.txHash = txHash; item.decidedAt = Date.now();
  audit('admin', `withdrawal_${decision}`, { withdrawalId: item.id, txHash: item.txHash }); save(); res.json({ withdrawal: item });
});

// Background payment watcher: activation is granted only after the incoming on-chain transfer is found.
setInterval(async () => {
  const pending = Object.values(db.activationOrders).filter(order => order.status === 'pending').slice(0, 25);
  for (const order of pending) {
    try { await checkActivationOrder(order); } catch (error) { console.warn('Activation watcher:', error.message); }
  }
}, 15000).unref();

// Telegram bot launch follows Thekiller S2.1: /start sends a direct t.me Mini App
// link, rather than a WebApp button pointing at WEBAPP_URL. The bot's Main Mini App
// (or optional named app) must be configured in @BotFather to resolve this link.
function buildMiniAppLink(startParam = '') {
  if (!BOT_USERNAME || !/^[A-Za-z0-9_]{5,32}$/.test(BOT_USERNAME)) {
    throw new Error('BOT_USERNAME must be the public username of the S7G bot (without @).');
  }
  const appPath = BOT_APP_SHORT_NAME ? `/${encodeURIComponent(BOT_APP_SHORT_NAME)}` : '';
  const base = `https://t.me/${BOT_USERNAME}${appPath}`;
  return startParam ? `${base}?startapp=${encodeURIComponent(String(startParam).slice(0, 64))}` : base;
}

// Button that opens the Mini App directly inside Telegram (web_app button): no BotFather
// "Main Mini App" setup needed. Falls back to the t.me link when WEBAPP_URL is not HTTPS.
function miniAppUrl(startParam = '') {
  const url = new URL(WEBAPP_URL.startsWith('https://') ? WEBAPP_URL : 'https://invalid.invalid');
  if (startParam) url.searchParams.set('startapp', String(startParam).slice(0, 64));
  return url.toString();
}
function miniAppButton(text, startParam = '') {
  if (WEBAPP_URL.startsWith('https://')) return Markup.button.webApp(text, miniAppUrl(startParam));
  return Markup.button.url(text, buildMiniAppLink(startParam));
}

// Optional Telegram bot: /start opens the configured Telegram Mini App, as in Thekiller S2.1.
if (BOT_TOKEN) {
  try {
    const bot = new Telegraf(BOT_TOKEN);
    botRef = bot;
    const BOT_TEXT = {
      ar: {
        welcome: name => `<b>أهلاً ${name} 👋</b>\n\nمرحباً بك في <b>S7G Mining</b> — منصة التعدين والمكافآت على شبكة TON.\n\n💎 عدّن كل 24 ساعة\n🏆 ارفع مستواك بحيازة S7G\n🎯 أنجز المهام واكسب أكثر\n👥 ادعُ أصدقاءك وخذ مكافأة الإحالة\n\nاضغط الزر بالأسفل لفتح التطبيق.`,
        open: 'فتح S7G Mining',
        help: '<b>المساعدة</b>\n\nاضغط «فتح S7G Mining» للوصول إلى التعدين والمهام والمحفظة والإحالات.\nلن نطلب منك أبداً عبارة الاسترداد أو المفتاح الخاص.'
      },
      en: {
        welcome: name => `<b>Welcome, ${name} 👋</b>\n\nThis is <b>S7G Mining</b> — mining and rewards on the TON network.\n\n💎 Mine every 24 hours\n🏆 Level up by holding S7G\n🎯 Complete tasks to earn more\n👥 Invite friends for referral rewards\n\nTap the button below to open the app.`,
        open: 'Open S7G Mining',
        help: '<b>Help</b>\n\nTap “Open S7G Mining” to access mining, tasks, wallet and referrals.\nWe will never ask for your seed phrase or private key.'
      }
    };
    const botLang = ctx => (String(ctx.from?.language_code || '').toLowerCase().startsWith('ar') ? 'ar' : 'en');
    const esc = v => String(v || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    bot.start(async ctx => {
      const known = db.users[String(ctx.from?.id)]; if (known?.botBlocked) { known.botBlocked = false; save(); }
            const L = BOT_TEXT[botLang(ctx)];
      await ctx.reply(L.welcome(esc(ctx.from?.first_name) || 'friend'), { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...Markup.inlineKeyboard([[miniAppButton('💎 ' + L.open, ctx.startPayload || '')]]) });
    });
    bot.command('help', ctx => {
      const L = BOT_TEXT[botLang(ctx)];
      return ctx.reply(L.help, { parse_mode: 'HTML', ...Markup.inlineKeyboard([[miniAppButton('💎 ' + L.open)]]) });
    });
    if (WEBAPP_URL.startsWith('https://')) bot.telegram.setChatMenuButton({ menuButton: { type: 'web_app', text: 'Mining', web_app: { url: miniAppUrl() } } }).catch(error => console.error('[S7G] menu button setup failed:', error.message));
    if (process.env.BOT_MODE === 'polling') {
      bot.launch().then(() => console.log(`[S7G] Telegram polling started; Mini App: ${miniAppUrl()}`))
        .catch(error => console.error('[S7G] Telegram polling failed:', error.message));
    } else if (process.env.BOT_WEBHOOK_PATH && process.env.BOT_WEBHOOK_SECRET) {
      app.use(bot.webhookCallback(process.env.BOT_WEBHOOK_PATH, 'https'));
      bot.telegram.setWebhook(`${PUBLIC_URL}${process.env.BOT_WEBHOOK_PATH}`, { secret_token: process.env.BOT_WEBHOOK_SECRET })
        .catch(error => console.error('[S7G] Telegram webhook setup failed:', error.message));
    }
    process.once('SIGINT', () => bot.stop('SIGINT'));
    process.once('SIGTERM', () => bot.stop('SIGTERM'));
  } catch (error) { console.error('[S7G] Telegram bot setup failed:', error.message); }
}

const distPath = path.join(ROOT, 'dist');
if (fs.existsSync(distPath)) {
  // Express 5 uses path-to-regexp v8; the old unnamed wildcard route crashes
  // during startup. Serve static assets first, then use a method/path-neutral
  // middleware for client-side routes (including '/').
  app.use(express.static(distPath, { index: false }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path === '/api' || req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distPath, 'index.html'), error => {
      if (error) next(error);
    });
  });
} else if (fs.existsSync(path.join(ROOT, 'public', 'admin.html'))) {
  app.get('/', (_req, res) => res.redirect('/admin'));
}
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error.' });
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[S7G] HTTP server listening on 0.0.0.0:${PORT}`);
  console.log(`[S7G] Database state: ${hasSupabaseConfig ? 'connecting via Supabase service role' : 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing'}`);
  console.log(`[S7G] TON network: ${TON_NETWORK}; Jetton master: ${JETTON_MASTER}`);
  console.log(`[S7G] Mode: ${DEMO_MODE ? 'DEMO (not for real rewards)' : 'production configuration'}`);
  initializeDatabase();
});

server.on('error', error => {
  console.error('[S7G] HTTP server error:', error);
  process.exitCode = 1;
});
