'use strict';

const fs = require('fs');
const path = require('path');

// Signes reconnus par l'API.
const SIGNS = ['rock', 'paper', 'scissors'];

// Adresse du serveur et délai de rafraîchissement de GET /matches.
const API_URL = (process.env.CHIFOUMI_API_URL || 'https://chifoumi.formatrice-ia.fr').replace(/\/$/, '');
const REFRESH_INTERVAL_MS = 1500;

// Règle stricte demandée :
// - rock (pierre)      -> scissors (ciseaux)
// - paper (feuille)    -> rock (pierre)
// - scissors (ciseaux) -> paper (feuille)
const COUNTER_LAST_BOSS = {
    rock: 'scissors',
    paper: 'rock',
    scissors: 'paper',
};

let cachedLastBossSign = null;
let cachedRoundOrder = null;
let isRefreshing = false;
let lastRefreshError = null;
let hasLoggedSchemaWarning = false;

function normalizeSign(value) {
    if (typeof value !== 'string') return null;
    const cleaned = value.trim().toLowerCase();
    return SIGNS.includes(cleaned) ? cleaned : null;
}

function getToken() {
    if (process.env.CHIFOUMI_TOKEN) {
        return process.env.CHIFOUMI_TOKEN.trim();
    }
    try {
        const envPath = path.join(__dirname, '.env');
        const content = fs.readFileSync(envPath, 'utf8');
        const match = content.match(/^\s*CHIFOUMI_TOKEN\s*=\s*(.+)$/m);
        if (!match) return null;
        return match[1].trim().replace(/^['"]|['"]$/g, '');
    } catch {
        return null;
    }
}

function readBossSignFromMatch(match) {
    if (!match || typeof match !== 'object') return null;

    const candidates = [
        match.bossSign,
        match.boss_sign,
        match.bossMove,
        match.boss_move,
        match.bossChoice,
        match.boss_choice,
        match.bossAction,
        match.boss_action,
        match.opponentSign,
        match.opponent_sign,
        match.boss && match.boss.sign,
        match.boss && match.boss.move,
        match.boss && match.boss.choice,
        match.boss && match.boss.action,
        match.opponent && match.opponent.sign,
        match.round && match.round.bossSign,
        match.round && match.round.boss_sign,
        match.result && match.result.bossSign,
        match.result && match.result.boss_sign,
    ];

    for (const candidate of candidates) {
        const sign = normalizeSign(candidate);
        if (sign) return sign;
    }
    return null;
}

function getMatchOrderValue(match, fallbackIndex) {
    if (!match || typeof match !== 'object') return fallbackIndex;

    const numericKeys = [
        match.roundNumber,
        match.round_number,
        match.roundId,
        match.round_id,
        match.number,
        match.id,
        match.round && match.round.number,
        match.round && match.round.id,
    ];

    for (const val of numericKeys) {
        if (typeof val === 'number' && Number.isFinite(val)) return val;
        if (typeof val === 'string' && /^\d+$/.test(val)) return Number(val);
    }

    const dateKeys = [
        match.resolvedAt,
        match.resolved_at,
        match.endedAt,
        match.ended_at,
        match.updatedAt,
        match.updated_at,
        match.createdAt,
        match.created_at,
    ];

    for (const val of dateKeys) {
        if (typeof val === 'string') {
            const ts = Date.parse(val);
            if (!Number.isNaN(ts)) return ts;
        }
    }

    return fallbackIndex;
}

function getMatchesArray(data) {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== 'object') return null;
    return [data.matches, data.items, data.data, data.results, data.rounds].find(Array.isArray) || null;
}

function extractLatestBossInfo(data) {
    if (!data || typeof data !== 'object') return null;

    const directSign = normalizeSign(
        data.lastBossSign ?? data.last_boss_sign ?? data.bossSign ?? data.boss_sign
    );
    if (directSign) {
        return { bossSign: directSign, order: 'latest' };
    }

    const list = getMatchesArray(data);
    if (!list || list.length === 0) return null;

    let latestOrder = -Infinity;
    let latestBossSign = null;

    for (let i = 0; i < list.length; i += 1) {
        const bossSign = readBossSignFromMatch(list[i]);
        if (!bossSign) continue;

        const order = getMatchOrderValue(list[i], i);
        if (order >= latestOrder) {
            latestOrder = order;
            latestBossSign = bossSign;
        }
    }

    if (!latestBossSign) return null;
    return { bossSign: latestBossSign, order: latestOrder };
}

async function fetchMatchesJson(token) {
    const headerVariants = [];
    if (token) {
        headerVariants.push({ Authorization: `Bearer ${token}` });
        headerVariants.push({ Authorization: token });
    }
    headerVariants.push({});

    let lastStatus = null;

    for (const headers of headerVariants) {
        const response = await fetch(`${API_URL}/matches`, { headers });
        if (response.ok) {
            return response.json();
        }
        lastStatus = response.status;
        if (response.status !== 401 && response.status !== 403) {
            break;
        }
    }

    throw new Error(`HTTP ${lastStatus}`);
}

async function refreshLastBossSign() {
    if (isRefreshing || typeof fetch !== 'function') return;
    isRefreshing = true;

    try {
        const data = await fetchMatchesJson(getToken());
        const info = extractLatestBossInfo(data);

        if (info) {
            if (info.bossSign !== cachedLastBossSign || info.order !== cachedRoundOrder) {
                cachedLastBossSign = info.bossSign;
                cachedRoundOrder = info.order;
                console.log(`[strategy] Boss (manche ${info.order}) : ${cachedLastBossSign} -> prochain coup : ${COUNTER_LAST_BOSS[cachedLastBossSign]}`);
            }
            lastRefreshError = null;
            return;
        }

        const list = getMatchesArray(data);
        if (list && list.length > 0 && !hasLoggedSchemaWarning) {
            hasLoggedSchemaWarning = true;
            const sample = list[0];
            console.log(
                '[strategy] Champ du boss introuvable dans GET /matches. Clés :',
                sample && typeof sample === 'object' ? Object.keys(sample) : typeof sample
            );
        }
    } catch (error) {
        if (error.message !== lastRefreshError) {
            lastRefreshError = error.message;
            console.log(`[strategy] Erreur GET /matches : ${error.message}`);
        }
    } finally {
        isRefreshing = false;
    }
}

refreshLastBossSign();
const refreshTimer = setInterval(refreshLastBossSign, REFRESH_INTERVAL_MS);
if (typeof refreshTimer.unref === 'function') {
    refreshTimer.unref();
}

// lastSign : dernier signe accepté depuis le lancement du bot, ou null.
// lastBossSign (optionnel) : utile uniquement pour tester manuellement.
function chooseSign(lastSign, lastBossSign = null) {
    const bossSign = normalizeSign(lastBossSign) || cachedLastBossSign;

    // Quand le dernier signe du boss est connu : UNIQUEMENT la règle demandée
    if (bossSign) {
        const target = COUNTER_LAST_BOSS[bossSign];
        console.log(`[strategy] lastBoss=${bossSign} -> choix=${target} (lastSign=${lastSign})`);
        return target;
    }

    // Seulement tant que GET /matches n'a encore retourné aucun coup du boss (ex. manche 1)
    const fallback = SIGNS.find((sign) => sign !== lastSign) || 'rock';
    console.log(`[strategy] ATTENTE : dernier signe du boss inconnu -> ${fallback}`);
    return fallback;
}

module.exports = { SIGNS, chooseSign };