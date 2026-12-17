import { useCallback, useEffect, useMemo, useState } from 'react';
import { ref, set as firebaseSet } from 'firebase/database';
import { db } from '../../lib/firebase';
import { runTransaction, set, isRtdbPermissionDenied } from '../../lib/rtdb';
import { recordGameStarted } from '../../lib/appMetrics.js';
import { useLocale } from '../../locales/LocaleContext';
import { useRoomGameState } from '../../lib/useRoomGameState';
import { useRoomSettings } from '../../lib/useRoomSettings';
import { useRtdbSync } from '../../lib/useRtdbSync';
import { usePiGameSession } from '../../lib/usePiGameSession';
import { getTablePlayers, getPlayerNameById } from '../../lib/guestPlayers';
import GameRules from '../../components/GameRules';
import GameRulesList from '../../components/GameRulesList';
import GameHostResetButton from '../../components/GameHostResetButton';
import GameRoomExitBar from '../../components/GameRoomExitBar';
import GameLobbyGuestWait from '../../components/GameLobbyGuestWait';
import CollapsibleSection from '../../components/CollapsibleSection';
import CategorySelectionGrid from '../../components/CategorySelectionGrid';
import { HostShareOptions } from '../../components/RoomInviteQR';
import DubletCardFace from './DubletCardFace';
import {
    MAX_DUBLET_CARDS,
    applyMatchClaim,
    buildCardIndex,
    buildStartGameState,
    normalizeIdList,
    resolveAutoDeckCardCount,
    resolveDubletLobbySettings,
} from './engine';
import { EMOJI_CATEGORY_IDS } from './emojiSets';

const WINNER_DELAY_MS = 2500;

const DEFAULT_SETTINGS = {
    deckSizeMode: 'auto',
    deckCardCount: 13,
    wrongPenalty: 1,
    emojiCategory: 'faces',
};

const DEFAULT_STATE = {
    isGameStarted: false,
    phase: 'lobby',
    finishedAt: null,
    winnerIds: null,
    wrongPenalty: 1,
    deckSizeMode: 'auto',
    deckCardCount: 13,
    symbolsPerCard: 8,
    emojiCategory: 'faces',
    cardDeck: [],
    centerPileCardIds: [],
    centerTopCardId: null,
    centerVersion: 0,
    playersState: {},
    lastMatch: null,
};

function DubletSettingsPanel({
    roomId,
    draftSettings,
    setDraftSettings,
    activePlayers,
    t,
}) {
    const playerCount = activePlayers.length;
    const minCards = Math.max(3, playerCount + 1);
    const resolved = useMemo(
        () => resolveDubletLobbySettings(draftSettings, playerCount),
        [draftSettings, playerCount]
    );
    const deckSizeMode = draftSettings.deckSizeMode === 'manual' ? 'manual' : 'auto';
    const manualDeckCardCount = Number.isFinite(Number(draftSettings.deckCardCount))
        ? Math.max(minCards, Math.min(MAX_DUBLET_CARDS, Math.round(Number(draftSettings.deckCardCount))))
        : resolveAutoDeckCardCount(playerCount);
    const selectedCategory = draftSettings.emojiCategory || 'faces';
    const wrongPenalty = Number(draftSettings.wrongPenalty ?? 1);

    const emojiCategories = useMemo(
        () => EMOJI_CATEGORY_IDS.map((id) => ({
            id,
            name: t(`gameSetup.dublet.emojiCategory.${id}`),
            desc: '',
        })),
        [t]
    );

    const persistField = useCallback((key, value) => {
        setDraftSettings((prev) => ({ ...prev, [key]: value }));
        void firebaseSet(ref(db, `rooms/${roomId}/settings/${key}`), value);
    }, [roomId, setDraftSettings]);

    const setDeckSizeMode = useCallback((mode) => {
        if (mode === 'manual') {
            const deckCardCount = manualDeckCardCount || resolveAutoDeckCardCount(playerCount);
            setDraftSettings((prev) => ({ ...prev, deckSizeMode: 'manual', deckCardCount }));
            void firebaseSet(ref(db, `rooms/${roomId}/settings/deckSizeMode`), 'manual');
            void firebaseSet(ref(db, `rooms/${roomId}/settings/deckCardCount`), deckCardCount);
            return;
        }
        setDraftSettings((prev) => ({ ...prev, deckSizeMode: 'auto' }));
        void firebaseSet(ref(db, `rooms/${roomId}/settings/deckSizeMode`), 'auto');
    }, [manualDeckCardCount, playerCount, roomId, setDraftSettings]);

    const setDeckCardCount = useCallback((delta) => {
        const next = Math.max(minCards, Math.min(MAX_DUBLET_CARDS, manualDeckCardCount + delta));
        setDraftSettings((prev) => ({ ...prev, deckSizeMode: 'manual', deckCardCount: next }));
        void firebaseSet(ref(db, `rooms/${roomId}/settings/deckSizeMode`), 'manual');
        void firebaseSet(ref(db, `rooms/${roomId}/settings/deckCardCount`), next);
    }, [manualDeckCardCount, minCards, roomId, setDraftSettings]);

    const setWrongPenalty = useCallback((delta) => {
        const next = Math.max(0, Math.min(5, wrongPenalty + delta));
        persistField('wrongPenalty', next);
    }, [persistField, wrongPenalty]);

    const setEmojiCategory = useCallback((categoryId) => {
        if (!EMOJI_CATEGORY_IDS.includes(categoryId)) return;
        persistField('emojiCategory', categoryId);
    }, [persistField]);

    return (
        <CollapsibleSection
            toggleLabel={t('gameSetup.dublet.settingsShow')}
            toggleLabelOpen={t('gameSetup.dublet.settingsHide')}
            defaultOpen
            plainBody
        >
            <div className="dublet-settings">
                <p className="dublet-settings__title">{t('gameSetup.dublet.deckSizeModeTitle')}</p>
                <div className="games-grid categories-grid">
                    {['auto', 'manual'].map((mode) => (
                        <button
                            key={mode}
                            type="button"
                            className={deckSizeMode === mode ? 'category-btn-selected' : 'category-btn-unselected'}
                            onClick={() => setDeckSizeMode(mode)}
                        >
                            <span className="game-title">{t(`gameSetup.dublet.deckSizeMode.${mode}`)}</span>
                            <span className="game-desc">{t(`gameSetup.dublet.deckSizeMode.${mode}Hint`)}</span>
                        </button>
                    ))}
                </div>

                {deckSizeMode === 'auto' ? (
                    <p className="dublet-settings__hint">
                        {t('gameSetup.dublet.autoDeckHint', {
                            count: playerCount,
                            cards: resolved.deckCardCount,
                            symbols: resolved.symbolsPerCard,
                        })}
                    </p>
                ) : (
                    <>
                        <p className="dublet-settings__title">{t('gameSetup.dublet.deckCardCountTitle')}</p>
                        <div className="dublet-settings__stepper">
                            <button type="button" className="btn-counter" onClick={() => setDeckCardCount(-1)} aria-label="-">−</button>
                            <span className="dublet-settings__stepper-value">{manualDeckCardCount}</span>
                            <button type="button" className="btn-counter" onClick={() => setDeckCardCount(1)} aria-label="+">+</button>
                        </div>
                        <p className="dublet-settings__hint">
                            {t('gameSetup.dublet.manualDeckHint', {
                                min: minCards,
                                max: MAX_DUBLET_CARDS,
                                symbols: resolveDubletLobbySettings({
                                    ...draftSettings,
                                    deckSizeMode: 'manual',
                                    deckCardCount: manualDeckCardCount,
                                }, playerCount).symbolsPerCard,
                            })}
                        </p>
                    </>
                )}

                <p className="dublet-settings__title">{t('gameSetup.dublet.penaltyTitle')}</p>
                <div className="dublet-settings__stepper">
                    <button type="button" className="btn-counter" onClick={() => setWrongPenalty(-1)} aria-label="-">−</button>
                    <span className="dublet-settings__stepper-value">{wrongPenalty}</span>
                    <button type="button" className="btn-counter" onClick={() => setWrongPenalty(1)} aria-label="+">+</button>
                </div>
                <p className="dublet-settings__hint">{t('gameSetup.dublet.penaltyHint')}</p>

                <p className="dublet-settings__title">{t('gameSetup.dublet.emojiCategoryTitle')}</p>
                <CategorySelectionGrid
                    categories={emojiCategories}
                    selectedIds={[selectedCategory]}
                    onToggle={setEmojiCategory}
                />
            </div>
        </CollapsibleSection>
    );
}

function DubletScoreboard({ players, playersState, t }) {
    const rows = useMemo(() => {
        return players
            .map((p) => ({
                id: p.id,
                name: p.name,
                collected: playersState?.[p.id]?.collectedCount ?? 0,
                score: playersState?.[p.id]?.score ?? 0,
            }))
            .sort((a, b) => b.collected - a.collected || b.score - a.score);
    }, [players, playersState]);

    return (
        <ul className="dublet-scoreboard">
            {rows.map((row) => (
                <li key={row.id} className="dublet-scoreboard__row">
                    <span className="dublet-scoreboard__name">{row.name}</span>
                    <span className="dublet-scoreboard__stats">
                        {t('gameUi.dubletCollected', { count: row.collected })}
                        {' · '}
                        {t('gameUi.dubletScore', { score: row.score })}
                    </span>
                </li>
            ))}
        </ul>
    );
}

function Dublet({
    isHost,
    canManageRoom = isHost,
    onLeave,
    gameId = 'dublet',
    myPlayerId,
    tablePlayers = [],
    roomId,
    shareOptions,
}) {
    const { t } = useLocale();
    const { syncOpts, rtdbBusy } = useRtdbSync();
    const roomSettings = useRoomSettings(roomId, DEFAULT_SETTINGS);
    const roomData = useRoomGameState(roomId, DEFAULT_STATE, { mergeDefaults: true });
    const [draftOverride, setDraftOverride] = useState(null);
    const [optimisticState, setOptimisticState] = useState(null);
    const [prevRoomStarted, setPrevRoomStarted] = useState(roomData.isGameStarted);
    const [winnerShownForAt, setWinnerShownForAt] = useState(null);
    const [expiredFlashAt, setExpiredFlashAt] = useState(null);
    const [startErrorKey, setStartErrorKey] = useState('');
    const [isStarting, setIsStarting] = useState(false);

    if (roomData.isGameStarted !== prevRoomStarted) {
        setPrevRoomStarted(roomData.isGameStarted);
        if (roomData.isGameStarted && optimisticState) {
            setOptimisticState(null);
        }
    }

    const draftSettings = useMemo(
        () => (draftOverride?.base === roomSettings
            ? draftOverride.value
            : { ...DEFAULT_SETTINGS, ...roomSettings }),
        [draftOverride, roomSettings]
    );

    const setDraftSettings = useCallback((updater) => {
        setDraftOverride((prev) => {
            const current = prev?.base === roomSettings
                ? prev.value
                : { ...DEFAULT_SETTINGS, ...roomSettings };
            const next = typeof updater === 'function' ? updater(current) : updater;
            return { base: roomSettings, value: next };
        });
    }, [roomSettings]);

    const effectiveData = optimisticState ?? roomData;
    const gameStarted = effectiveData.isGameStarted === true;
    const playing = effectiveData.phase === 'playing';
    const finished = effectiveData.phase === 'finished';

    const activePlayers = useMemo(
        () => getTablePlayers(tablePlayers).filter((p) => p?.id && !p.isKicked),
        [tablePlayers]
    );

    const playerNameById = useMemo(
        () => new Map(activePlayers.map((p) => [p.id, p.name || p.id])),
        [activePlayers]
    );

    const cardIndex = useMemo(
        () => buildCardIndex(
            effectiveData.cardDeck || [],
            effectiveData.emojiCategory || 'faces',
            effectiveData.symbolsPerCard || 8
        ),
        [effectiveData.cardDeck, effectiveData.emojiCategory, effectiveData.symbolsPerCard]
    );
    const myState = effectiveData.playersState?.[myPlayerId];
    const myCard = cardIndex.get(myState?.topCardId);
    const centerCard = cardIndex.get(effectiveData.centerTopCardId);
    const centerRemaining = normalizeIdList(effectiveData.centerPileCardIds).length;

    usePiGameSession(gameStarted && !finished);

    useEffect(() => {
        if (!finished || !effectiveData.finishedAt) {
            return undefined;
        }
        const finishedAt = effectiveData.finishedAt;
        const elapsed = Date.now() - finishedAt;
        const remaining = Math.max(0, WINNER_DELAY_MS - elapsed);
        const timeoutId = setTimeout(() => setWinnerShownForAt(finishedAt), remaining);
        return () => clearTimeout(timeoutId);
    }, [finished, effectiveData.finishedAt]);

    const showWinner = Boolean(
        finished && effectiveData.finishedAt && winnerShownForAt === effectiveData.finishedAt
    );

    const lastMatch = effectiveData.lastMatch;
    const activeFlashAt = lastMatch?.at && lastMatch.playerId === myPlayerId ? lastMatch.at : null;
    const localFlash = activeFlashAt && expiredFlashAt !== activeFlashAt
        ? (lastMatch.ok ? 'ok' : 'bad')
        : null;

    useEffect(() => {
        if (!activeFlashAt) return undefined;
        const timeoutId = setTimeout(() => setExpiredFlashAt(activeFlashAt), 900);
        return () => clearTimeout(timeoutId);
    }, [activeFlashAt]);

    const startGame = useCallback(async () => {
        if (isStarting) return;
        setStartErrorKey('');
        const playerIds = activePlayers.map((p) => p.id);
        if (playerIds.length < 2) {
            setStartErrorKey('gameSetup.dublet.needPlayers');
            return;
        }

        const resolved = resolveDubletLobbySettings(draftSettings, playerIds.length);
        if (resolved.deckCardCount < playerIds.length + 1) {
            setStartErrorKey('gameSetup.dublet.deckTooSmall');
            return;
        }

        setIsStarting(true);
        try {
            const nextState = buildStartGameState(playerIds, draftSettings);
            setOptimisticState(nextState);
            await firebaseSet(ref(db, `rooms/${roomId}/gameState`), nextState);
            recordGameStarted(roomId, 'dublet');
        } catch (err) {
            console.error('[dublet] startGame', err);
            setOptimisticState(null);
            if (isRtdbPermissionDenied(err)) {
                setStartErrorKey('gameSetup.dublet.startErrorPermission');
            } else {
                setStartErrorKey('gameSetup.dublet.startError');
            }
        } finally {
            setIsStarting(false);
        }
    }, [activePlayers, draftSettings, roomId, isStarting]);

    const claimSymbol = useCallback(async (symbol) => {
        if (!playing || rtdbBusy || !symbol) return;

        const centerVersion = effectiveData.centerVersion;
        const gameStateRef = ref(db, `rooms/${roomId}/gameState`);

        await runTransaction(gameStateRef, (current) => {
            const next = applyMatchClaim(current, myPlayerId, symbol, centerVersion);
            return next || undefined;
        });
    }, [playing, rtdbBusy, effectiveData.centerVersion, myPlayerId, roomId]);

    const resetTable = useCallback(async () => {
        setOptimisticState(null);
        await set(ref(db, `rooms/${roomId}/gameState`), null, syncOpts);
    }, [roomId, syncOpts]);

    const winnerNames = useMemo(() => {
        const ids = effectiveData.winnerIds || [];
        if (!ids.length) return '—';
        return ids.map((id) => playerNameById.get(id) || id).join(', ');
    }, [effectiveData.winnerIds, playerNameById]);

    const resolvedLobby = useMemo(
        () => resolveDubletLobbySettings(draftSettings, activePlayers.length),
        [draftSettings, activePlayers.length]
    );

    const minCardsOk = resolvedLobby.deckCardCount >= activePlayers.length + 1;

    return (
        <div className="dublet-game">
            {!gameStarted ? (
                <div>
                    <GameRules title={t('games.dublet.name')}>
                        <GameRulesList gameId="dublet" />
                    </GameRules>
                    {isHost ? (
                        <div className="game-host-controls">
                            <DubletSettingsPanel
                                roomId={roomId}
                                draftSettings={draftSettings}
                                setDraftSettings={setDraftSettings}
                                activePlayers={activePlayers}
                                t={t}
                            />
                            <p className="dublet-settings__players-hint">
                                {t('gameSetup.dublet.playersHint', { count: activePlayers.length })}
                            </p>
                            <button
                                type="button"
                                className="btn-main-action"
                                disabled={activePlayers.length < 2 || !minCardsOk || isStarting}
                                onClick={() => void startGame()}
                            >
                                {isStarting ? t('gameSetup.dublet.starting') : t('gameSetup.dublet.startButton')}
                            </button>
                            {startErrorKey ? (
                                <p className="telepathy-wait-host text-error">{t(startErrorKey)}</p>
                            ) : null}
                            {activePlayers.length < 2 && !startErrorKey ? (
                                <p className="telepathy-wait-host">{t('gameSetup.dublet.needPlayers')}</p>
                            ) : null}
                            {!minCardsOk && !startErrorKey ? (
                                <p className="telepathy-wait-host">{t('gameSetup.dublet.deckTooSmall')}</p>
                            ) : null}
                            <HostShareOptions shareOptions={shareOptions} />
                        </div>
                    ) : (
                        <GameLobbyGuestWait gameId={gameId} />
                    )}
                </div>
            ) : (
                <div>
                    <p className="dublet-pile-meta">
                        {finished
                            ? t('gameUi.dubletPileEmpty')
                            : t('gameUi.dubletPileRemaining', { count: centerRemaining })}
                    </p>

                    <div className="dublet-table">
                        <div className="dublet-table__center content-panel content-panel--dark">
                            <p className="dublet-table__label">{t('gameUi.dubletCenterCard')}</p>
                            <DubletCardFace card={centerCard} size="lg" />
                        </div>

                        <div className={`dublet-table__player content-panel content-panel--dark ${localFlash === 'ok' ? 'dublet-table__player--ok' : ''} ${localFlash === 'bad' ? 'dublet-table__player--bad' : ''}`}>
                            <p className="dublet-table__label">{t('gameUi.dubletYourCard')}</p>
                            <DubletCardFace
                                card={myCard}
                                size="lg"
                                clickable={playing}
                                disabled={rtdbBusy}
                                onSymbolClick={(symbol) => void claimSymbol(symbol)}
                            />
                            <p className="dublet-table__stats">
                                {t('gameUi.dubletCollected', { count: myState?.collectedCount ?? 0 })}
                                {' · '}
                                {t('gameUi.dubletScore', { score: myState?.score ?? 0 })}
                            </p>
                        </div>
                    </div>

                    {effectiveData.lastMatch ? (
                        <p className={`dublet-last-match ${effectiveData.lastMatch.ok ? 'dublet-last-match--ok' : 'dublet-last-match--bad'}`}>
                            {effectiveData.lastMatch.ok
                                ? t('gameUi.dubletMatchOk', {
                                    name: getPlayerNameById(activePlayers, effectiveData.lastMatch.playerId)
                                        || effectiveData.lastMatch.playerId,
                                    symbol: effectiveData.lastMatch.symbol,
                                })
                                : t('gameUi.dubletMatchBad', {
                                    name: getPlayerNameById(activePlayers, effectiveData.lastMatch.playerId)
                                        || effectiveData.lastMatch.playerId,
                                    symbol: effectiveData.lastMatch.symbol,
                                })}
                        </p>
                    ) : null}

                    <div className="dublet-scoreboard-wrap content-panel content-panel--dark">
                        <p className="dublet-scoreboard-wrap__title">{t('gameUi.dubletScoreboard')}</p>
                        <DubletScoreboard
                            players={activePlayers}
                            playersState={effectiveData.playersState}
                            t={t}
                        />
                    </div>

                    {finished && showWinner ? (
                        <div className="dublet-winner content-panel content-panel--dark">
                            <p className="dublet-winner__title">{t('gameUi.dubletGameOver')}</p>
                            <p className="dublet-winner__names">{t('gameUi.dubletWinner', { names: winnerNames })}</p>
                        </div>
                    ) : null}

                    {isHost ? (
                        <div className="game-host-controls">
                            <HostShareOptions shareOptions={shareOptions} />
                            <GameHostResetButton
                                gameId={gameId}
                                canManageRoom={canManageRoom}
                                onLeave={onLeave}
                                onReset={() => void resetTable()}
                                busy={rtdbBusy}
                            />
                        </div>
                    ) : null}
                </div>
            )}

            <GameRoomExitBar
                gameId={gameId}
                canManageRoom={canManageRoom}
                onLeave={onLeave}
                forceResetTable={resetTable}
            />
        </div>
    );
}

export default Dublet;
