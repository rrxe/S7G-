import { useCallback, useEffect, useMemo, useState } from 'react';
import LoadingScreen from './components/LoadingScreen';
import BrandEmblem from './components/BrandEmblem';
import HeroArt from './components/HeroArt';
import MiningReactor from './components/MiningReactor';
import { haptic, installFX, CountUp, Countdown } from './lib/fx';
import { beginCell } from '@ton/core';
import { useTonConnectUI, useTonWallet } from '@tonconnect/ui-react';
import {
  Activity, ArrowDownToLine, ArrowRight, ArrowUpRight, BadgeCheck, Bell,
  Check, CheckCircle2, ChevronRight, CircleDollarSign, Clock3, Copy,
  ExternalLink, Gift, Home, LockKeyhole, Menu, RefreshCw, ShieldCheck,
  Sparkles, Star, Target, Users, Wallet, X, Zap, Globe2, Trophy, Lock, Crown
} from 'lucide-react';
import { detectLanguage, directionFor, formatNumber, LANGUAGES, translate, type Lang } from './lib/i18n';

type User = {
  id: string; telegram?: { first_name?: string; username?: string };
  balance: number; totalMined: number; totalWithdrawn: number;
  wallet: string | null; walletVerified: boolean; walletVerifiedAt: number | null;
  jettonBalance: number; miningLevel: number; miningRate: number;
  activatedAt: number | null; mining: any; referralCode: string; referrals: number; tasksDone?: string[];
};
type Task = { id: string; title: string; description?: string; type: 'channel' | 'url'; url: string; chatId?: string; reward: number; active: boolean };
type Chain = { balance: number; level: number; rate: number; nextBalance: number | null; nextLevel: number | null };
type Level = { level: number; minBalance: number; dailyReward: number };
type AppData = { user: User; chain: Chain; levels: Level[]; settings: { minimumWithdraw: number; walletMinimum: number; activationAmount: string; activationReceiver: string; miningEnabled: boolean }; tasks: Task[]; demo?: boolean };
type SubState = { required: boolean; complete: boolean; channels: Array<{ id: string; title: string; url: string; joined?: boolean }> };

declare global { interface Window { Telegram?: any } }

const STONFI_URL = 'https://app.ston.fi/swap?chartVisible=false&ft=GRAM&tt=EQDVgEEjf1_QYrQAwmVAzkgNTsBNRrE9Bmi34bQ5JuztR9WL&fa=%2225%22';
const shortAddress = (value: string | null) => value ? `${value.slice(0, 7)}…${value.slice(-6)}` : 'Not connected';

const API_TIMEOUT_MS = 18000;

async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const tg = window.Telegram?.WebApp;
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  headers.set('X-Telegram-Init-Data', tg?.initData || '');
  headers.set('X-Start-Param', tg?.initDataUnsafe?.start_param || new URLSearchParams(location.search).get('startapp') || '');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const response = await fetch(`/api${path}`, { ...options, headers, signal: controller.signal, cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || `Request failed (${response.status})`);
    return data as T;
  } catch (error: any) {
    if (controller.signal.aborted || error?.name === 'AbortError') {
      throw new Error(`S7G server did not respond within ${Math.round(API_TIMEOUT_MS / 1000)} seconds. Check the Dokploy logs and Supabase connection, then retry.`);
    }
    if (error instanceof TypeError) {
      throw new Error('Could not reach the S7G server. Check the app domain and HTTPS configuration.');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export default function App() {
  const [tonConnectUI] = useTonConnectUI();
  const wallet = useTonWallet();
  const [data, setData] = useState<AppData | null>(null);
  const [sub, setSub] = useState<SubState | null>(null);
  const [page, setPage] = useState<'home' | 'levels' | 'tasks' | 'referrals' | 'wallet'>('home');
  const [lang, setLang] = useState<Lang>(detectLanguage);
  const [langOpen, setLangOpen] = useState(false);
  const t = (key: string, values?: Record<string, string | number>) => translate(lang, key, values);
  const fmt = (value: number) => formatNumber(value, lang);
  const [notice, setNotice] = useState<{ kind: 'good' | 'bad'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [splashLeaving, setSplashLeaving] = useState(false);
  const [minimumSplashElapsed, setMinimumSplashElapsed] = useState(false);
  const [busy, setBusy] = useState('');
  const [tick, setTick] = useState(Date.now());
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [activateOpen, setActivateOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('10000');
  const [referral, setReferral] = useState<{ referrals: number; reward: number; link: string } | null>(null);
  const [activationOrder, setActivationOrder] = useState<string | null>(null);
  useEffect(() => installFX(), []);
  useEffect(() => { if (notice?.kind === 'good') haptic('success'); }, [notice]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = directionFor(lang);
    try { localStorage.setItem('s7g-language', lang); } catch { /* storage may be blocked in embedded browsers */ }
  }, [lang]);

  const refresh = useCallback(async () => {
    const [me, subscription] = await Promise.all([api<AppData>('/me'), api<SubState>('/subscriptions/status')]);
    setData(me); setSub(subscription);
  }, []);

  // Keep the branded intro visible for at least 1.8 seconds, even when the API responds instantly.
  useEffect(() => {
    const timer = window.setTimeout(() => setMinimumSplashElapsed(true), 1800);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (loading || !minimumSplashElapsed) return;
    setSplashLeaving(true);
    const timer = window.setTimeout(() => setSplashLeaving(false), 240);
    return () => window.clearTimeout(timer);
  }, [loading, minimumSplashElapsed]);

  useEffect(() => {
    window.Telegram?.WebApp?.ready?.();
    window.Telegram?.WebApp?.expand?.();
    refresh().catch(error => setNotice({ kind: 'bad', text: error.message })).finally(() => setLoading(false));
    const timer = window.setInterval(() => setTick(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!wallet) return;
    const proofItem: any = wallet.connectItems?.tonProof;
    if (!proofItem || !('proof' in proofItem)) return;
    let cancelled = false;
    setBusy(t('processing'));
    api('/ton-proof/verify', {
      method: 'POST',
      body: JSON.stringify({
        address: wallet.account.address,
        network: wallet.account.chain,
        public_key: wallet.account.publicKey,
        proof: { ...proofItem.proof, state_init: wallet.account.walletStateInit }
      })
    }).then(async () => {
      if (cancelled) return;
      setNotice({ kind: 'good', text: t('walletVerifiedSuccess') });
      await refresh();
    }).catch(error => {
      if (cancelled) return;
      setNotice({ kind: 'bad', text: error.message });
      tonConnectUI.disconnect().catch(() => undefined);
    }).finally(() => { if (!cancelled) setBusy(''); });
    return () => { cancelled = true; };
  }, [wallet, refresh, tonConnectUI]);

  const mining = data?.user.mining;
  const isRunning = mining?.status === 'running';
  const canClaim = isRunning && tick >= Number(mining.endsAt);
  const progress = useMemo(() => {
    if (!isRunning) return 0;
    return Math.min(100, Math.max(0, ((tick - mining.startedAt) / (24 * 60 * 60 * 1000)) * 100));
  }, [tick, isRunning, mining?.startedAt]);

  const withBusy = async (_key: string, action: () => Promise<void>) => {
    setBusy(t('processing')); setNotice(null);
    try { await action(); }
    catch (error: any) { setNotice({ kind: 'bad', text: error.message || 'Something went wrong.' }); }
    finally { setBusy(''); }
  };

  const connectWallet = () => withBusy('Preparing secure wallet connection…', async () => {
    // A restored connection may not contain a fresh ton_proof item. Reconnect so the
    // wallet receives a new, one-use server challenge for this session.
    if (tonConnectUI.connected) await tonConnectUI.disconnect();
    const { payload } = await api<{ payload: string }>('/ton-proof/payload', { method: 'POST', body: '{}' });
    tonConnectUI.setConnectRequestParameters({ state: 'ready', value: { tonProof: payload } });
    await tonConnectUI.openModal();
  });

  const refreshBalance = () => withBusy('Checking TON blockchain…', async () => {
    const result = await api<{ chain: Chain; user: User }>('/wallet/refresh', { method: 'POST', body: '{}' });
    setData(current => current ? { ...current, user: result.user, chain: result.chain } : current);
    setNotice({ kind: 'good', text: t('balanceUpdated') });
  });

  const disconnectWallet = () => withBusy('Disconnecting verified wallet…', async () => {
    await api('/wallet/disconnect', { method: 'POST', body: '{}' });
    await tonConnectUI.disconnect();
    await refresh();
    setNotice({ kind: 'good', text: t('walletDisconnected') });
  });

  const activate = () => withBusy('Preparing activation payment…', async () => {
    if (!data?.user.walletVerified) throw new Error('Connect and verify your wallet first.');
    const order = await api<{ orderId: string; memo: string; receiver: string; amount: string }>('/activation/order', { method: 'POST', body: '{}' });
    if ('activated' in order) { await refresh(); return; }
    setActivationOrder(order.orderId);
    const payload = beginCell().storeUint(0, 32).storeStringTail(order.memo).endCell().toBoc().toString('base64');
    await tonConnectUI.sendTransaction({
      validUntil: Math.floor(Date.now() / 1000) + 300,
      messages: [{ address: order.receiver, amount: String(Math.round(Number(order.amount) * 1e9)), payload }]
    });
    setNotice({ kind: 'good', text: t('paymentPending') });
    for (let i = 0; i < 20; i++) {
      await new Promise(resolve => window.setTimeout(resolve, 5000));
      const status = await api<{ status: string; activated: boolean }>(`/activation/${order.orderId}`);
      if (status.activated || status.status === 'paid') {
        setNotice({ kind: 'good', text: t('activationSuccess') });
        setActivationOrder(null); await refresh(); return;
      }
    }
    setNotice({ kind: 'good', text: t('paymentPending') });
  });

  const startMining = () => withBusy('Starting 24-hour mining…', async () => {
    await api('/mining/start', { method: 'POST', body: '{}' });
    await refresh(); setNotice({ kind: 'good', text: t('miningStarted') });
  });
  const claimMining = () => withBusy('Claiming mining reward…', async () => {
    const result = await api<{ reward: number }>('/mining/claim', { method: 'POST', body: '{}' });
    await refresh(); setNotice({ kind: 'good', text: t('miningClaimed', { amount: fmt(result.reward) }) });
  });
  const openTask = (task: Task) => withBusy(`Opening ${task.title}…`, async () => {
    const result = await api<{ url: string }>(`/tasks/${task.id}/open`, { method: 'POST', body: '{}' });
    window.open(result.url, '_blank', 'noopener,noreferrer');
    setNotice({ kind: 'good', text: t('taskComplete') });
  });
  const completeTask = (task: Task) => withBusy(`Verifying ${task.title}…`, async () => {
    const result = await api<{ reward: number }> (`/tasks/${task.id}/complete`, { method: 'POST', body: '{}' });
    await refresh(); setNotice({ kind: 'good', text: t('taskVerified', { amount: fmt(result.reward) }) });
  });
  const openReferrals = async () => {
    setPage('referrals');
    try { setReferral(await api('/referrals')); } catch (error: any) { setNotice({ kind: 'bad', text: error.message }); }
  };
  const requestWithdraw = () => withBusy('Submitting withdrawal request…', async () => {
    await api('/withdrawals', { method: 'POST', body: JSON.stringify({ amount: Number(withdrawAmount) }) });
    setWithdrawOpen(false); await refresh(); setNotice({ kind: 'good', text: t('withdrawalSubmitted') });
  });

  const nav = [
    { id: 'home', label: t('home'), icon: Home },
    { id: 'levels', label: t('levels'), icon: Trophy },
    { id: 'tasks', label: t('tasks'), icon: Target },
    { id: 'referrals', label: t('invite'), icon: Users },
    { id: 'wallet', label: t('wallet'), icon: Wallet }
  ] as const;

  if (loading || !minimumSplashElapsed || splashLeaving) return <LoadingScreen leaving={splashLeaving} lang={lang} />;
  if (!data) return <div className="boot boot-error" dir={directionFor(lang)}><div className="brand-mark"><BrandEmblem /></div><div className="boot-title">S7G MINING</div><h2>{t('unableConnect')}</h2><p>{notice?.text || t('loadError')}</p><button className="primary-btn" onClick={() => location.reload()}><RefreshCw size={15} /> {t('retry')}</button><small className="boot-foot">{t('ecosystem')}</small></div>;

  const user = data.user;
  const requiredSub = Boolean(sub?.required && !sub.complete);
  const levelRows = [...(data.levels || [])].sort((a, b) => a.level - b.level);
  const currentLevelRow = levelRows.find(level => level.level === user.miningLevel) || levelRows[0];
  const nextLevelRow = levelRows.find(level => level.level === user.miningLevel + 1);
  const currentThreshold = Number(currentLevelRow?.minBalance || 0);
  const nextThreshold = Number(nextLevelRow?.minBalance || 0);
  const levelProgress = nextLevelRow && nextThreshold > currentThreshold
    ? Math.max(0, Math.min(100, ((Number(data.chain.balance) - currentThreshold) / (nextThreshold - currentThreshold)) * 100))
    : 100;

  return (
    <div className="app-shell" dir={directionFor(lang)}>
            <header className="topbar">
        <div className="brand"><div className="brand-mark"><BrandEmblem /></div><div><b>S7G <span>MINING</span></b><small>{t('ecosystem')}</small></div></div>
        <div className="top-actions"><div className="status-pill"><i /> {t('network')}</div><button className="language-trigger" type="button" onClick={() => setLangOpen(true)} aria-label={t('language')} title={t('language')}><Globe2 size={16} /><span>{lang.toUpperCase()}</span></button><button className="icon-button" type="button" onClick={() => refresh().catch(error => setNotice({ kind: 'bad', text: error.message }))} aria-label={t('refresh')} title={t('refresh')}><RefreshCw size={17} /></button></div>
      </header>

      <main className="main-content">
        {data.demo && <div className="demo-strip"><Sparkles size={14} /> {t('demoNotice')}</div>}
        {notice && <div className={`notice ${notice.kind}`}><span>{notice.kind === 'good' ? <CheckCircle2 size={16} /> : <X size={16} />}</span><p>{notice.text}</p><button onClick={() => setNotice(null)}><X size={15} /></button></div>}

        {requiredSub ? (
          <section className="panel subscription-panel">
            <div className="section-kicker"><LockKeyhole size={14} /> {t('accessRequired')}</div>
            <h1>{t('joinChannels')}</h1><p className="muted">{t('joinChannelsDesc')}</p>
            <div className="task-list">{sub?.channels.map(channel => <div className="task-card" key={channel.id}><div className="task-symbol"><Users size={19} /></div><div className="task-info"><b>{channel.title}</b><small>{channel.joined ? t('membershipVerified') : t('joinFirst')}</small></div><a className="sub-action" href={channel.url} target="_blank" rel="noreferrer">{t('join')} <ExternalLink size={13} /></a></div>)}</div>
            <button className="primary-btn full" onClick={() => withBusy('Checking subscriptions…', async () => { const s = await api<SubState>('/subscriptions/status'); setSub(s); if (!s.complete) throw new Error(t('missingMembership')); })}>{t('verifyMembership')} <ArrowRight size={16} /></button>
          </section>
        ) : <div className="page" key={page}>
          {page === 'home' && <>
            <section className="welcome-row"><div><div className="section-kicker"><Sparkles size={14} /> {t('homeEyebrow')}</div><h1>{t('welcomeBack')}{user.telegram?.first_name ? <>, <bdi>{user.telegram.first_name}</bdi></> : ''}</h1><p className="muted">{t('journey')}</p></div><div className="avatar">{(user.telegram?.first_name || 'S').charAt(0).toUpperCase()}</div></section>
            <section className="hero-card">
                            <div className="hero-top"><span className="gold-label"><Zap size={13} fill="currentColor" /> {t('miningBalance')}</span><span className="level-chip"><Star size={12} fill="currentColor" /> LVL {user.miningLevel}</span></div>
              <div className="hero-balance"><strong><CountUp value={data.user.balance} format={fmt} /></strong><span>S7G</span></div>
              <div className="hero-bottom"><div><small>{t('lifetimeMined')}</small><b>{fmt(user.totalMined)} S7G</b></div><div className="hero-line" /><div><small>{t('dailyRate')}</small><b>{fmt(user.miningRate)} S7G</b></div></div>
              <div className="hero-coin"><BrandEmblem /></div><HeroArt />
            </section>
            <div className="stat-grid"><div className="stat-card"><span><Wallet size={15} /> {t('walletHolding')}</span><b>{fmt(data.chain.balance)} <small>S7G</small></b><em>{t('onchainVerified')}</em></div><div className="stat-card"><span><Activity size={15} /> {t('miningLevel')}</span><b>{user.miningLevel}<small> / {data.levels?.length || 10}</small></b><em>{data.chain.nextBalance ? `${fmt(data.chain.nextBalance - data.chain.balance)} S7G ${t('toNext')}` : t('maxLevel')}</em></div></div>
            <section className="panel mining-panel">
              <div className="panel-heading"><div><div className="section-kicker"><Zap size={13} /> {t('dailyMining')}</div><h2>{isRunning ? t('miningActive') : user.activatedAt ? t('readyToMine') : t('unlockMining')}</h2></div><span className={`live-pill ${isRunning ? 'active' : ''}`}><i /> {isRunning ? t('active') : t('cycle24')}</span></div>
              <div className={`mining-stage ${isRunning ? (canClaim ? 'is-ready' : 'is-active') : 'is-idle'}`}>
                <div className="stage-status"><i />{isRunning ? t('active') : t('dailyMining')}</div>
                <MiningReactor state={isRunning ? (canClaim ? 'ready' : 'mining') : 'idle'} progress={progress} />
                <div className="reactor-readout">
                  <strong>{isRunning ? <Countdown endsAt={Number(mining.endsAt)} onDone={() => setTick(Date.now())} /> : fmt(user.miningRate)}</strong>
                  <span>{isRunning ? t('timeLeft') : t('s7gDay')}</span>
                </div>
              </div>
              <div className="mining-caption">{isRunning ? (canClaim ? t('cycleComplete') : t('miningCycle', { amount: fmt(mining.reward) })) : user.activatedAt ? t('earnEvery24h', { amount: fmt(user.miningRate) }) : t('verifyToStart')}</div>
              {!user.activatedAt ? <button className="primary-btn full" onClick={() => setActivateOpen(true)}>{t('startMining')} <Zap size={16} /></button> : isRunning ? <button className={`primary-btn full ${canClaim ? '' : 'disabled'}`} disabled={!canClaim || Boolean(busy)} onClick={claimMining}>{canClaim ? t('claimReward') : t('miningProgress')} <ArrowDownToLine size={16} /></button> : <button className="primary-btn full" disabled={!data.settings.miningEnabled || Boolean(busy)} onClick={startMining}>{data.settings.miningEnabled ? t('startMining') : t('miningPaused')} <Zap size={16} /></button>}
              <div className="mining-foot"><span><Clock3 size={13} /> {t('cycle24')}</span><span><ShieldCheck size={13} /> {t('serverVerified')}</span><span><Sparkles size={13} /> {t('levelBoosted')}</span></div>
            </section>
            <section className="panel level-panel"><div className="panel-heading"><div><div className="section-kicker"><Star size={13} /> {t('holdingBoost')}</div><h2>{t('increaseRate')}</h2></div><span className="level-chip">LEVEL {user.miningLevel}</span></div><div className="level-track"><div className="level-fill" style={{ width: `${Math.min(100, (user.miningLevel / Math.max(1, levelRows.length || 10)) * 100)}%` }} /></div><div className="level-meta"><span>{t('current')}: {fmt(user.jettonBalance)} S7G</span><span>{data.chain.nextBalance ? `${t('next')}: ${fmt(data.chain.nextBalance)}` : t('topLevel')}</span></div><div className="level-callout">{t('holdForRate')}</div><button className="text-link" onClick={() => setPage('levels')}>{t('viewLevelRequirements')} <ChevronRight size={15} /></button></section>
            <div className="quick-row"><button onClick={() => setPage('tasks')}><div className="quick-icon"><Target size={18} /></div><span>{t('earnTasks')}</span><ChevronRight size={15} /></button><button onClick={openReferrals}><div className="quick-icon gold"><Users size={18} /></div><span>{t('inviteFriends')}</span><ChevronRight size={15} /></button></div>
          </>}

          {page === 'levels' && <section className="page-section levels-page">
            <div className="section-kicker"><Trophy size={14} /> {t('levelsEyebrow')}</div>
            <h1>{t('levelsTitle')}</h1>
            <p className="muted">{t('levelsDesc')}</p>
            <div className="levels-hero panel">
              <div className="levels-hero-top"><div><span>{t('currentTier')}</span><strong>LVL {user.miningLevel}</strong></div><div className="levels-crown"><Crown size={25} /></div></div>
              <div className="levels-metrics"><div><small>{t('dailyEarning')}</small><b>{fmt(user.miningRate)} <em>S7G</em></b></div><div><small>{t('currentHolding')}</small><b>{fmt(data.chain.balance)} <em>S7G</em></b></div></div>
              <div className="levels-progress-heading"><span>{t('progressNext')}</span><b>{nextLevelRow ? `${Math.round(levelProgress)}%` : '100%'}</b></div>
              <div className="levels-progress-track"><span style={{ width: `${levelProgress}%` }} /></div>
              <p>{nextLevelRow ? t('unlockNext', { amount: fmt(Math.max(0, nextThreshold - Number(data.chain.balance))), level: nextLevelRow.level }) : t('maxTier')}</p>
              {!user.walletVerified && <small className="levels-wallet-hint"><Lock size={13} /> {t('walletToUpdate')}</small>}
            </div>
            <div className="levels-list-heading"><div><span className="section-kicker">S7G PROGRESSION</span><h2>{t('levelRequirement')}</h2></div><span className="levels-count">{t('levelsCount')}</span></div>
            <div className="levels-list">{levelRows.map(level => {
              const unlocked = Number(data.chain.balance) >= Number(level.minBalance);
              const current = level.level === user.miningLevel;
              return <article className={`level-row ${unlocked ? 'unlocked' : 'locked'} ${current ? 'current' : ''}`} key={level.level}>
                <div className="level-row-icon">{current ? <Crown size={17} /> : unlocked ? <Check size={17} /> : <Lock size={16} />}</div>
                <div className="level-row-main"><div className="level-row-title"><b>Level {level.level}</b>{current && <span>{t('currentLevel')}</span>}</div><small>{t('levelRequirement')}: {fmt(level.minBalance)} S7G</small></div>
                <div className="level-row-reward"><b>+{fmt(level.dailyReward)}</b><small>{t('levelDailyReward')}</small></div>
                <span className="level-row-status">{unlocked ? t('levelUnlocked') : t('levelLocked')}</span>
              </article>;
            })}{!levelRows.length && <div className="empty-state">{t('noLevels')}</div>}</div>
          </section>}

          {page === 'tasks' && <section className="page-section"><div className="section-kicker"><Target size={14} /> {t('rewardsCenter')}</div><h1>{t('earnMore')}</h1><p className="muted">{t('tasksDesc')}</p><div className="task-summary"><div><b>{user.tasksDone?.length || 0}</b><small>{t('completed')}</small></div><div><b>{data.tasks.length}</b><small>{t('available')}</small></div><div><b>{fmt(data.tasks.filter(task => !user.tasksDone?.includes(task.id)).reduce((sum, task) => sum + task.reward, 0))}</b><small>{t('leftToEarn')}</small></div></div><div className="task-list">{data.tasks.map(task => { const done = (user as any).tasksDone?.includes(task.id); return <div className="task-card" key={task.id}><div className="task-symbol">{task.type === 'channel' ? <Users size={19} /> : <ExternalLink size={19} />}</div><div className="task-info"><b>{task.title}</b><small>{task.description || (task.type === 'channel' ? t('joinCommunity') : t('openTaskLink'))}</small><strong>+{fmt(task.reward)} S7G</strong></div><button className={`task-button ${done ? 'done' : ''}`} disabled={done || Boolean(busy)} onClick={() => done ? undefined : task.type === 'url' ? openTask(task) : openTask(task)}>{done ? <Check size={16} /> : t('open')}</button><button className={`verify-task ${done ? 'done' : ''}`} disabled={done || Boolean(busy)} onClick={() => completeTask(task)}>{done ? t('done') : t('verify')}</button></div>; })}{!data.tasks.length && <div className="empty-state">{t('noTasks')}</div>}</div></section>}

          {page === 'referrals' && <section className="page-section"><div className="section-kicker"><Users size={14} /> {t('referralProgram')}</div><h1>{t('growFriends')}</h1><p className="muted">{t('referralDesc')}</p><div className="referral-hero"><div className="referral-emblem"><Users size={33} /></div><span>{t('inviteReward')}</span><strong>+{fmt(referral?.reward || 100)} <small>S7G</small></strong><p>{t('earnAfter')}</p></div><div className="stat-grid"><div className="stat-card"><span><Users size={15} /> {t('yourReferrals')}</span><b>{referral?.referrals ?? user.referrals}</b><em>{t('friendsInvited')}</em></div><div className="stat-card"><span><Gift size={15} /> {t('reward')}</span><b>{fmt(referral?.reward || 100)}<small> S7G</small></b><em>{t('perActivated')}</em></div></div><div className="panel invite-box"><div className="section-kicker">{t('personalLink')}</div><div className="invite-url">{referral?.link || t('loadingInvite')}</div><button className="primary-btn full" onClick={() => withBusy('Preparing invite link…', async () => { const result = referral || await api('/referrals'); if (!result?.link) throw new Error('Referral link is unavailable'); setReferral(result); await navigator.clipboard.writeText(result.link); setNotice({ kind: 'good', text: t('copiedLink') }); })}><Copy size={16} /> {t('copyLink')}</button><button className="secondary-btn full" onClick={() => withBusy('Opening Telegram share…', async () => { const result = referral || await api('/referrals'); if (!result?.link) throw new Error('Referral link is unavailable'); setReferral(result); window.open(`https://t.me/share/url?url=${encodeURIComponent(result.link)}&text=${encodeURIComponent('Join S7G Mining')}`, '_blank'); })}>{t('shareTelegram')} <ArrowUpRight size={15} /></button></div></section>}

          {page === 'wallet' && <section className="page-section"><div className="section-kicker"><Wallet size={14} /> {t('tonWallet')}</div><h1>{t('yourWallet')}</h1><p className="muted">{t('walletDesc')}</p><div className="panel wallet-card"><div className="wallet-brand-row"><div className="ton-gem">◇</div><div><b>TON Connect</b><small>{t('officialProtocol')}</small></div><span className="secure-chip"><ShieldCheck size={13} /> {t('secure')}</span></div>{user.walletVerified ? <><div className="connected-address"><div><small>{t('connectedWallet')}</small><b>{shortAddress(user.wallet)}</b></div><span className="verified"><BadgeCheck size={16} /> {t('verified')}</span></div><div className="wallet-balance"><small>{t('onchainBalance')}</small><strong>{fmt(data.chain.balance)} <em>S7G</em></strong><button className="refresh-inline" onClick={refreshBalance}><RefreshCw size={14} />{t('refreshBalance')}</button></div><button className="secondary-btn full" onClick={disconnectWallet}><X size={15} />{t('disconnect')}</button></> : <><div className="wallet-empty"><div className="wallet-graphic"><Wallet size={34} /></div><b>{t('noVerifiedWallet')}</b><p>{t('walletInstructions')}</p></div><button className="primary-btn full" disabled={Boolean(busy)} onClick={connectWallet}>{t('connectWallet')} <ArrowRight size={16} /></button></>}</div>
            <div className="panel activation-panel"><div className="panel-heading"><div><div className="section-kicker"><LockKeyhole size={13} /> {t('miningActivation')}</div><h2>{user.activatedAt ? t('miningUnlocked') : t('activateAccount')}</h2></div><span className={`state-tag ${user.activatedAt ? 'ok' : ''}`}>{user.activatedAt ? t('active') : t('required')}</span></div>{user.activatedAt ? <div className="activation-success"><CheckCircle2 size={25} /><div><b>{t('activationConfirmed')}</b><small>{t('paymentDetected')}</small></div></div> : <><p className="muted">{t('activationFine')}</p><div className="fee-line"><span>{t('activationFee')}</span><strong>{data.settings.activationAmount} GRAM</strong></div><div className="fee-line"><span>{t('destinationWallet')}</span><code>{shortAddress(data.settings.activationReceiver)}</code></div><button className="primary-btn full" disabled={!user.walletVerified || Boolean(busy)} onClick={activate}>{t('payActivate')} <ArrowRight size={16} /></button></>}</div>
            <div className="panel buy-panel"><div className="panel-heading"><div><div className="section-kicker"><CircleDollarSign size={13} /> {t('getS7g')}</div><h2>{t('buyStonfi')}</h2></div><span className="external-chip">DEX</span></div><p className="muted">{t('swapGram')}</p><a href={STONFI_URL} target="_blank" rel="noreferrer" className="primary-btn full">{t('openStonfi')} <ArrowUpRight size={16} /></a><div className="contract-line"><small>{t('jettonMaster')}</small><code>{shortAddress('EQDVgEEjf1_QYrQAwmVAzkgNTsBNRrE9Bmi34bQ5JuztR9WL')}</code></div></div>
            <div className="panel withdraw-panel"><div className="panel-heading"><div><div className="section-kicker"><ArrowDownToLine size={13} /> {t('withdrawals')}</div><h2>{t('requestWithdrawal')}</h2></div><span className="state-tag">{t('manualReview')}</span></div><div className="withdraw-rules"><div><CheckCircle2 size={14} /> {t('minimumMined', { amount: fmt(data.settings.minimumWithdraw) })}</div><div><CheckCircle2 size={14} /> {t('minimumHeld', { amount: fmt(data.settings.walletMinimum) })}</div><div><CheckCircle2 size={14} /> {t('verifiedOnly')}</div></div><button className="primary-btn full" disabled={!user.activatedAt || !user.walletVerified || user.balance < data.settings.minimumWithdraw} onClick={() => setWithdrawOpen(true)}>{t('requestWithdrawal')} <ArrowRight size={16} /></button><small className="fine-print">{t('adminReview')}</small></div>
          </section>}
        </div>}
      </main>

      {!requiredSub && <nav className="bottom-nav" style={{ ['--idx' as any]: Math.max(0, nav.findIndex(n => n.id === page)), ['--n' as any]: nav.length }}><span className="nav-pill" aria-hidden="true" />{nav.map(item => { const Icon = item.icon; return <button key={item.id} className={page === item.id ? 'selected' : ''} onClick={() => item.id === 'referrals' ? openReferrals() : setPage(item.id)}><Icon size={19} /><span>{item.label}</span></button>; })}</nav>}

      {langOpen && <div className="modal-backdrop language-backdrop" onClick={() => setLangOpen(false)}><section className="modal-card language-modal" role="dialog" aria-modal="true" aria-labelledby="language-title" onClick={event => event.stopPropagation()}><div className="modal-head"><div><div className="section-kicker">S7G GLOBAL</div><h2 id="language-title">{t('chooseLanguage')}</h2><p className="muted">{t('languageDesc')}</p></div><button className="icon-button" onClick={() => setLangOpen(false)} aria-label={t('cancel')}><X size={18} /></button></div><div className="language-grid">{LANGUAGES.map(item => <button type="button" key={item.code} className={`language-option ${lang === item.code ? 'selected' : ''}`} onClick={() => { setLang(item.code); setLangOpen(false); }}><span>{item.native}</span><small>{item.english}</small>{lang === item.code && <CheckCircle2 size={16} />}</button>)}</div></section></div>}

      {activateOpen && !user.activatedAt && <div className="modal-backdrop" onClick={() => setActivateOpen(false)}><div className="modal-card activate-modal" role="dialog" aria-modal="true" onClick={event => event.stopPropagation()}>
        <button className="icon-button modal-x" onClick={() => setActivateOpen(false)} aria-label={t('cancel')}><X size={18} /></button>
        <div className="activate-gem"><BrandEmblem /></div>
        <h2>{t('activationNeededTitle')}</h2>
        <p className="muted">{t('activationNeededDesc')}</p>
        <ol className="activate-steps">
          <li className={user.walletVerified ? 'done' : 'now'}><i>{user.walletVerified ? <Check size={14} /> : '1'}</i><span>{t('stepWallet')}</span></li>
          <li className={user.walletVerified ? 'now' : ''}><i>2</i><span>{t('stepPay')}<b>{data.settings.activationAmount} GRAM</b></span></li>
        </ol>
        <button className="primary-btn full" disabled={Boolean(busy)} onClick={() => { setActivateOpen(false); if (user.walletVerified) activate(); else connectWallet(); }}>{user.walletVerified ? t('payActivate') : t('connectWallet')} <ArrowRight size={16} /></button>
        <button className="secondary-btn full" onClick={() => setActivateOpen(false)}>{t('maybeLater')}</button>
      </div></div>}
      {withdrawOpen && <div className="modal-backdrop" onClick={() => setWithdrawOpen(false)}><div className="modal-card" onClick={event => event.stopPropagation()}><div className="modal-head"><div><div className="section-kicker">{t('withdrawals')}</div><h2>{t('withdrawTitle')}</h2></div><button className="icon-button" onClick={() => setWithdrawOpen(false)}><X size={18} /></button></div><label className="field-label">{t('withdrawAmount')}</label><input type="number" min={data.settings.minimumWithdraw} value={withdrawAmount} onChange={event => setWithdrawAmount(event.target.value)} /><div className="modal-note">{t('availableBalance', { amount: fmt(user.balance), wallet: shortAddress(user.wallet) })}</div><button className="primary-btn full" disabled={Boolean(busy) || Number(withdrawAmount) < data.settings.minimumWithdraw || Number(withdrawAmount) > user.balance} onClick={requestWithdraw}>{t('submit')} <ArrowRight size={16} /></button></div></div>}
      {busy && <div className="busy-toast"><span className="spinner small" />{busy}</div>}
    </div>
  );
}
