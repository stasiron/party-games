import { EMOJI_CATEGORY_IDS, getEmojisForCategory } from './emojiSets';

/** Stała płaszczyzna rzutowa PG(2,7): 57 kart, 8 symboli, 57 unikalnych symboli. */
export const DUBLET_ORDER = 7;
export const SYMBOLS_PER_CARD = DUBLET_ORDER + 1;
export const SYMBOL_POOL_SIZE = DUBLET_ORDER * DUBLET_ORDER + DUBLET_ORDER + 1;

export const DECK_PRESETS = {
    small: { order: DUBLET_ORDER, symbolsPerCard: SYMBOLS_PER_CARD, totalCards: 13 },
    medium: { order: DUBLET_ORDER, symbolsPerCard: SYMBOLS_PER_CARD, totalCards: 31 },
    full: { order: DUBLET_ORDER, symbolsPerCard: SYMBOLS_PER_CARD, totalCards: SYMBOL_POOL_SIZE },
};

export const DECK_PRESET_IDS = Object.keys(DECK_PRESETS);
export const AUTO_DECK_CARD_STEPS = [13, 31, SYMBOL_POOL_SIZE];

export const MAX_DUBLET_CARDS = SYMBOL_POOL_SIZE;

export function getDeckPreset(presetId) {
    return DECK_PRESETS[presetId] || DECK_PRESETS.full;
}

export function resolveOrderForCardCount() {
    return DUBLET_ORDER;
}

export function getSymbolsPerCardForCount() {
    return SYMBOLS_PER_CARD;
}

/** Najmniejsza talia (13 / 31 / 57) mieszcząca graczy + stos środkowy. */
export function resolveAutoDeckPreset(playerCount = 2) {
    const minCards = Math.max(3, (playerCount || 0) + 1);
    for (const presetId of DECK_PRESET_IDS) {
        if (DECK_PRESETS[presetId].totalCards >= minCards) return presetId;
    }
    return 'full';
}

export function resolveAutoDeckCardCount(playerCount = 2) {
    const minCards = Math.max(3, (playerCount || 0) + 1);
    for (const count of AUTO_DECK_CARD_STEPS) {
        if (count >= minCards) return count;
    }
    return MAX_DUBLET_CARDS;
}

export function resolveDubletLobbySettings(settings = {}, playerCount = 2) {
    const minCards = Math.max(3, (playerCount || 0) + 1);
    const deckSizeMode = settings.deckSizeMode === 'manual' ? 'manual' : 'auto';
    let deckCardCount;
    if (deckSizeMode === 'auto') {
        deckCardCount = resolveAutoDeckCardCount(playerCount);
    } else {
        const raw = Number(settings.deckCardCount);
        deckCardCount = Number.isFinite(raw)
            ? Math.max(minCards, Math.min(MAX_DUBLET_CARDS, Math.round(raw)))
            : resolveAutoDeckCardCount(playerCount);
    }
    return {
        deckSizeMode,
        deckCardCount,
        symbolsPerCard: SYMBOLS_PER_CARD,
        wrongPenalty: Math.max(0, Number(settings.wrongPenalty ?? 1) || 0),
        emojiCategory: EMOJI_CATEGORY_IDS.includes(settings.emojiCategory)
            ? settings.emojiCategory
            : 'faces',
    };
}

/**
 * Macierz incydencji PG(2,p) — każda para kart ma dokładnie jeden wspólny symbol.
 * Indeksy 0..p²+p (łącznie p²+p+1 symboli).
 */
export function generateRawDeck(order = DUBLET_ORDER) {
    const n = order;
    const cards = [];

    let card = [];
    for (let i = 1; i <= n + 1; i += 1) card.push(i);
    cards.push(card);

    for (let j = 1; j <= n; j += 1) {
        card = [1];
        for (let k = 1; k <= n; k += 1) {
            card.push(n * j + (k + 1));
        }
        cards.push(card);
    }

    for (let i = 1; i <= n; i += 1) {
        for (let j = 1; j <= n; j += 1) {
            card = [i + 1];
            for (let k = 1; k <= n; k += 1) {
                card.push(n + 2 + n * (k - 1) + (((i - 1) * (k - 1) + j - 1) % n));
            }
            cards.push(card);
        }
    }

    return cards.map((indices) => indices.map((value) => value - 1));
}

export function shuffleInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

export function buildDubletDeck({ deckCardCount = MAX_DUBLET_CARDS, emojiCategory = 'faces' } = {}) {
    const targetCount = Math.max(3, Math.min(MAX_DUBLET_CARDS, Math.round(deckCardCount) || MAX_DUBLET_CARDS));
    const raw = generateRawDeck(DUBLET_ORDER);
    getEmojisForCategory(emojiCategory, SYMBOL_POOL_SIZE);

    let cards = raw.map((indices, cardIndex) => ({
        id: `c${cardIndex}`,
        symbolIdx: [...indices],
    }));

    if (targetCount < cards.length) {
        cards = shuffleInPlace([...cards]).slice(0, targetCount);
        cards = cards.map((card, index) => ({ ...card, id: `c${index}` }));
    }

    return {
        cards,
        symbolsPerCard: SYMBOLS_PER_CARD,
        deckCardCount: cards.length,
    };
}

export function normalizeIdList(ids) {
    if (!ids) return [];
    if (Array.isArray(ids)) return ids.filter(Boolean);
    if (typeof ids === 'object') {
        return Object.keys(ids)
            .sort((a, b) => {
                const ai = Number(a);
                const bi = Number(b);
                if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
                return a.localeCompare(b);
            })
            .map((key) => ids[key])
            .filter(Boolean);
    }
    return [];
}

export function hydrateStoredCard(card, emojiCategory, symbolsPerCard = SYMBOLS_PER_CARD) {
    if (!card?.id) return null;
    const legacySymbols = normalizeCardList(card.symbols);
    if (legacySymbols.length > 0 && typeof legacySymbols[0] === 'string') {
        return { id: card.id, symbols: legacySymbols };
    }
    const pool = getEmojisForCategory(emojiCategory, SYMBOL_POOL_SIZE);
    const symbolIdx = Array.isArray(card.symbolIdx)
        ? card.symbolIdx
        : normalizeCardList(card.symbolIdx);
    const symbols = symbolIdx.map((idx) => pool[Number(idx)]);
    if (symbols.length !== symbolsPerCard || symbols.some((symbol) => !symbol)) {
        return null;
    }
    return { id: card.id, symbols };
}

export function buildCardIndex(cardDeck, emojiCategory, symbolsPerCard = SYMBOLS_PER_CARD) {
    const list = normalizeCardList(cardDeck);
    const map = new Map();
    for (const raw of list) {
        const card = hydrateStoredCard(raw, emojiCategory, symbolsPerCard);
        if (card) map.set(card.id, card);
    }
    return map;
}

export function normalizeCardList(cards) {
    if (!cards) return [];
    if (Array.isArray(cards)) return cards.filter(Boolean);
    if (typeof cards === 'object') {
        return Object.keys(cards)
            .sort((a, b) => {
                const ai = Number(a);
                const bi = Number(b);
                if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
                return a.localeCompare(b);
            })
            .map((key) => cards[key])
            .filter(Boolean);
    }
    return [];
}

export function cardDeckToStore(cards) {
    const out = {};
    for (const card of cards || []) {
        if (!card?.id) continue;
        out[card.id] = {
            id: card.id,
            symbolIdx: Array.isArray(card.symbolIdx) ? card.symbolIdx : [],
        };
    }
    return out;
}

export function findSharedSymbol(cardA, cardB) {
    if (!cardA?.symbols?.length || !cardB?.symbols?.length) return null;
    const setB = new Set(cardB.symbols);
    for (const symbol of cardA.symbols) {
        if (setB.has(symbol)) return symbol;
    }
    return null;
}

export function cardsShareSymbol(cardA, cardB, symbol) {
    if (!symbol || !cardA?.symbols || !cardB?.symbols) return false;
    return cardA.symbols.includes(symbol) && cardB.symbols.includes(symbol);
}

export function buildStartGameState(playerIds, settings = {}) {
    const resolved = resolveDubletLobbySettings(settings, playerIds.length);
    const wrongPenalty = resolved.wrongPenalty;
    const { cards, symbolsPerCard, deckCardCount } = buildDubletDeck({
        deckCardCount: resolved.deckCardCount,
        emojiCategory: resolved.emojiCategory,
    });
    const shuffled = shuffleInPlace([...cards]);
    const dealt = shuffled.slice(0, playerIds.length);
    const centerCards = shuffled.slice(playerIds.length);

    if (shuffled.length < playerIds.length + 1) {
        throw new Error('Not enough cards for players');
    }

    const playersState = {};
    playerIds.forEach((playerId, index) => {
        playersState[playerId] = {
            topCardId: dealt[index].id,
            collectedCount: 0,
            score: 0,
        };
    });

    const centerPileCardIds = centerCards.map((card) => card.id);
    const centerTopCardId = centerPileCardIds.length > 0
        ? centerPileCardIds[centerPileCardIds.length - 1]
        : null;

    return {
        isGameStarted: true,
        phase: 'playing',
        finishedAt: null,
        winnerIds: null,
        wrongPenalty,
        deckSizeMode: resolved.deckSizeMode,
        deckCardCount,
        symbolsPerCard,
        emojiCategory: resolved.emojiCategory,
        cardDeck: cardDeckToStore(shuffled),
        centerPileCardIds,
        centerTopCardId,
        centerVersion: 1,
        playersState,
        lastMatch: null,
        startedAt: Date.now(),
    };
}

export function findWinnersByCollected(playersState) {
    let maxCollected = -1;
    const ids = Object.keys(playersState || {});
    for (const id of ids) {
        const count = playersState[id]?.collectedCount ?? 0;
        if (count > maxCollected) maxCollected = count;
    }
    if (maxCollected < 0) return [];
    return ids.filter((id) => (playersState[id]?.collectedCount ?? 0) === maxCollected);
}

/**
 * Atomowa logika dopasowania (RTDB transaction).
 * Zwraca nowy stan lub null gdy brak zmiany.
 */
export function applyMatchClaim(state, playerId, symbol, expectedCenterVersion = null) {
    if (!state || state.phase !== 'playing' || !playerId || !symbol) return null;
    if (expectedCenterVersion != null && state.centerVersion !== expectedCenterVersion) {
        return null;
    }

    const cardIndex = buildCardIndex(
        state.cardDeck,
        state.emojiCategory,
        state.symbolsPerCard
    );
    const playerState = state.playersState?.[playerId];
    const centerCard = cardIndex.get(state.centerTopCardId);
    const playerCard = cardIndex.get(playerState?.topCardId);

    if (!playerState || !centerCard || !playerCard) return null;

    const penalty = Math.max(0, Number(state.wrongPenalty) || 0);
    const valid = cardsShareSymbol(playerCard, centerCard, symbol);
    const now = Date.now();

    if (!valid) {
        const nextPlayers = {
            ...state.playersState,
            [playerId]: {
                ...playerState,
                score: (playerState.score || 0) - penalty,
            },
        };
        return {
            ...state,
            playersState: nextPlayers,
            lastMatch: {
                playerId,
                symbol,
                ok: false,
                at: now,
                centerVersion: state.centerVersion,
            },
        };
    }

    const pile = normalizeIdList(state.centerPileCardIds);
    if (pile.length === 0) return null;

    const takenId = pile.pop();
    const nextPlayers = {
        ...state.playersState,
        [playerId]: {
            ...playerState,
            topCardId: takenId,
            collectedCount: (playerState.collectedCount || 0) + 1,
            score: (playerState.score || 0) + 1,
        },
    };

    const nextCenterTop = pile.length > 0 ? pile[pile.length - 1] : null;
    const nextVersion = (state.centerVersion || 0) + 1;
    const finished = pile.length === 0;

    return {
        ...state,
        playersState: nextPlayers,
        centerPileCardIds: pile,
        centerTopCardId: nextCenterTop,
        centerVersion: nextVersion,
        phase: finished ? 'finished' : 'playing',
        finishedAt: finished ? now : null,
        winnerIds: finished ? findWinnersByCollected(nextPlayers) : null,
        lastMatch: {
            playerId,
            symbol,
            ok: true,
            cardId: takenId,
            at: now,
            centerVersion: nextVersion,
        },
    };
}
