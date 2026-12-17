import { useCallback, useEffect, useMemo } from 'react';
import { ref, push, remove, onValue, onDisconnect } from 'firebase/database';
import { set, get, update } from '../../lib/rtdb';
import { db } from '../../lib/firebase';
import {
    buildRoomPublicEntry,
    roomDeleteUpdates,
    roomPublicPath,
} from '../../lib/roomIndex';
import {
    cycleAdmission,
    needsPasswordFromList,
    needsApprovalToJoin,
    isRoomClosedForNewPlayers,
    canJoinFromList,
    defaultShowCodeInList,
} from '../../lib/roomAccess';
import {
    hashRoomPassword,
    verifyRoomPassword,
    isValidRoomPassword,
    MIN_ROOM_PASSWORD_LENGTH,
    MAX_ROOM_PASSWORD_LENGTH,
} from '../../lib/roomPassword';
import { isGameCreationEnabled, isGameJoinEnabled } from '../../lib/cmsConfig.js';
import { getComingSoonMessage } from '../../lib/gameCatalog.js';
import { resolveGameId, isPlayableGameId } from '../../data/gameIds.js';
import { prefetchGameChunk } from '../../lib/prefetchGameChunk';
import { getJoinGraceMs } from '../../lib/lowPower';
import { recordRoomCreated, recordNewPlayerJoin } from '../../lib/appMetrics.js';
import { runKickSyncAfterRemove } from '../../lib/room/kickSyncRegistry';
import { PRESENCE_INDEX_ROOT, RATE_LIMITS_MS, LAST_ROOM_KEY } from '../constants';
import { generateRoomCode } from '../utils/localPrefs';
import { fetchRoomMeta } from '../../lib/room/roomMetaFetch';
import { resolveCanCloseRoom } from '../../lib/room/gameRoomContract';
import {
    buildFullRoomCloseUpdates,
    buildJoinRequestRemoveUpdates,
} from '../../lib/room/roomExit';

export function useRoomLifecycle(deps) {
    const {
        accountNickname,
        authUser,
        cachedRoomRef,
        cmsConfig,
        gameContent,
        isHost,
        isJoined,
        myPlayerId,
        myJoinRequestId,
        playerName,
        playersList,
        roomAdmission,
        roomShowCodeInList,
        selectedGame,
        selectedGameType,
        guestRoomPassword,
        guestJoinViaInvite,
        guestPasswordGranted,
        joinRequestList,
        waitingForApproval,
        currentRoomJoinMode,
        lastKnownRoomId,
        effectiveIsHost,
        hasAdminPowers,
        roomInviteUrl,
        // Ref z App (useRef) — alias z sufiksem Ref, żeby kompilator React wiedział, że .current wolno mutować.
        isLeavingVoluntarily: isLeavingVoluntarilyRef,
        isJoiningRef,
        isJoinedRef,
        myPlayerIdRef,
        joinGraceUntilRef,
        missingPlayerSinceRef,
        pendingJoinCountRef,
        showCodeInListRef,
        lastPlayersListFingerprintRef,
        lastPublicSyncFingerprintRef,
        isRateLimited,
        isAdminRateLimited,
        setSelectedGame,
        setSelectedGameType,
        setIsJoined,
        setIsHost,
        setMyPlayerId,
        setPlayersList,
        setNameError,
        setJoinStatus,
        setLastJoinResult,
        setGuestRoomPassword,
        setGuestPasswordError,
        setGuestPasswordGranted,
        setGuestJoinViaInvite,
        setCurrentRoomJoinMode,
        setRoomAdmission,
        setRoomShowCodeInList,
        setJoinRequestList,
        setWaitingForApproval,
        setMyJoinRequestId,
        setIsRoomLocked,
        setPlayerName,
        setLobbyMessage,
        setEntryRole,
        setHostRoomPassword,
        setShowAdminPanel,
        setShowAccountCenter,
        setAuthStatus,
        setLastKnownRoomId,
        runWithBusy,
        t,
    } = deps;

    const leaveToLobby = useCallback((options = {}) => {
        const { message = '', keepEntryRole = true } = options;
        isLeavingVoluntarilyRef.current = true;
        joinGraceUntilRef.current = 0;
        missingPlayerSinceRef.current = 0;
        isJoiningRef.current = false;
        cachedRoomRef.current = { players: null, gameId: null, joinMode: 'public', admission: 'open', updatedAt: 0 };
        pendingJoinCountRef.current = 0;
        showCodeInListRef.current = true;
        lastPlayersListFingerprintRef.current = '';
        lastPublicSyncFingerprintRef.current = '';
        setSelectedGame(null);
        setSelectedGameType(null);
        setIsJoined(false);
        setIsHost(false);
        setMyPlayerId(null);
        setPlayersList([]);
        setNameError('');
        setJoinStatus('');
        setLastJoinResult('');
        setGuestRoomPassword('');
        setGuestPasswordError('');
        setGuestPasswordGranted(false);
        setGuestJoinViaInvite(false);
        setCurrentRoomJoinMode('public');
        setRoomAdmission('open');
        setRoomShowCodeInList(true);
        setJoinRequestList([]);
        setWaitingForApproval(false);
        setMyJoinRequestId(null);
        setIsRoomLocked(false);
        setPlayerName(accountNickname.trim());
        if (message) setLobbyMessage(message);
        if (!keepEntryRole) setEntryRole(null);
        if (typeof window !== 'undefined') {
            try {
                const url = new URL(window.location.href);
                if (url.searchParams.has('room')) {
                    url.searchParams.delete('room');
                    window.history.replaceState({}, '', url.toString());
                }
            } catch {
                /* ignore URL cleanup */
            }
        }
        window.setTimeout(() => {
            isLeavingVoluntarilyRef.current = false;
        }, 600);
    }, [
        accountNickname,
        isLeavingVoluntarilyRef,
        joinGraceUntilRef,
        missingPlayerSinceRef,
        isJoiningRef,
        cachedRoomRef,
        pendingJoinCountRef,
        showCodeInListRef,
        lastPlayersListFingerprintRef,
        lastPublicSyncFingerprintRef,
        setSelectedGame,
        setSelectedGameType,
        setIsJoined,
        setIsHost,
        setMyPlayerId,
        setPlayersList,
        setNameError,
        setJoinStatus,
        setLastJoinResult,
        setGuestRoomPassword,
        setGuestPasswordError,
        setGuestPasswordGranted,
        setGuestJoinViaInvite,
        setCurrentRoomJoinMode,
        setRoomAdmission,
        setRoomShowCodeInList,
        setJoinRequestList,
        setWaitingForApproval,
        setMyJoinRequestId,
        setIsRoomLocked,
        setPlayerName,
        setLobbyMessage,
        setEntryRole,
    ]);

    const updatePresenceIndex = useCallback(async (uid, roomId, playerId) => {
        if (!uid) return;
        await set(ref(db, `${PRESENCE_INDEX_ROOT}/${uid}`), {
            roomId: roomId || '',
            playerId: playerId || '',
            updatedAt: Date.now(),
        });
    }, []);

    const clearPresenceIndex = useCallback(async (uid) => {
        if (!uid) return;
        await set(ref(db, `${PRESENCE_INDEX_ROOT}/${uid}`), null);
    }, []);

    const completeGuestJoin = useCallback(async (playerId, targetPlayerRef, currentAuthUid, joinStartedAt) => {
        try {
            onDisconnect(targetPlayerRef).update({
                isOnline: false,
                leaveReason: 'disconnect',
                leftAt: { '.sv': 'timestamp' },
            });
        } catch (discErr) {
            console.warn('[join] onDisconnect:', discErr);
        }
        if (currentAuthUid) {
            await updatePresenceIndex(currentAuthUid, selectedGame, playerId);
        }
        isJoinedRef.current = true;
        setIsJoined(true);
        setWaitingForApproval(false);
        setMyJoinRequestId(null);
        if (typeof window !== 'undefined') {
            window.localStorage.setItem(LAST_ROOM_KEY, selectedGame);
            setLastKnownRoomId(selectedGame);
        }
        setNameError('');
        joinGraceUntilRef.current = Date.now() + getJoinGraceMs();
        const elapsed = Math.round(performance.now() - joinStartedAt);
        setLastJoinResult(`Ostatnie wejście: ${elapsed} ms`);
        setJoinStatus('');
    }, [
        selectedGame,
        updatePresenceIndex,
        isJoinedRef,
        joinGraceUntilRef,
        setIsJoined,
        setWaitingForApproval,
        setMyJoinRequestId,
        setLastKnownRoomId,
        setNameError,
        setLastJoinResult,
        setJoinStatus,
    ]);

    const approveJoinRequest = useCallback(async (requestId) => {
        if (!selectedGame || !myPlayerId) return;
        await runWithBusy(async () => {
            const reqSnap = await get(ref(db, `rooms/${selectedGame}/joinRequests/${requestId}`));
            const req = reqSnap.val();
            if (!req || (req.status && req.status !== 'pending')) return;

            const playersRef = ref(db, `rooms/${selectedGame}/players`);
            const playerRef = push(playersRef);
            await update(ref(db), {
                [`rooms/${selectedGame}/players/${playerRef.key}`]: {
                    name: req.name,
                    authUid: req.authUid || null,
                    isHost: false,
                    isOnline: true,
                    isKicked: false,
                    joinedAt: Date.now(),
                    lastSeenAt: Date.now(),
                },
                [`rooms/${selectedGame}/joinRequests/${requestId}`]: {
                    ...req,
                    status: 'approved',
                    playerId: playerRef.key,
                },
            });
            recordNewPlayerJoin({
                dedupeKey: `${selectedGame}:${playerRef.key}`,
            });
            setLobbyMessage(t('errors.approvedPlayer', { name: req.name || t('common.player') }));
        });
    }, [selectedGame, myPlayerId, runWithBusy, setLobbyMessage, t]);

    const rejectJoinRequest = useCallback(async (requestId) => {
        if (!selectedGame) return;
        await remove(ref(db, `rooms/${selectedGame}/joinRequests/${requestId}`));
    }, [selectedGame]);

    const approveAllJoinRequests = useCallback(async () => {
        await Promise.all(joinRequestList.map((req) => approveJoinRequest(req.id)));
    }, [joinRequestList, approveJoinRequest]);

    const cycleRoomAdmission = useCallback(async () => {
        if (!selectedGame || !effectiveIsHost) return;
        const next = cycleAdmission(roomAdmission);
        await set(ref(db, `rooms/${selectedGame}/admission`), next);
        setRoomAdmission(next);
        setIsRoomLocked(next === 'closed');
    }, [selectedGame, effectiveIsHost, roomAdmission, setRoomAdmission, setIsRoomLocked]);

    const toggleShowCodeInList = useCallback(async () => {
        if (!selectedGame || !(effectiveIsHost || isHost)) return;
        const next = !roomShowCodeInList;
        showCodeInListRef.current = next;
        setRoomShowCodeInList(next);
        await update(ref(db), {
            [`rooms/${selectedGame}/showCodeInList`]: next,
            [`${roomPublicPath(selectedGame)}/showCodeInList`]: next,
        });
    }, [selectedGame, effectiveIsHost, isHost, roomShowCodeInList, showCodeInListRef, setRoomShowCodeInList]);

    const hostShareOptions = useMemo(() => {
        if (!selectedGame || (!isHost && !effectiveIsHost)) return null;
        return {
            inviteUrl: roomInviteUrl,
            roomId: selectedGame,
            showCodeInList: roomShowCodeInList,
            onToggleShowCodeInList: toggleShowCodeInList,
            guestPanel: isJoined ? {
                playersList,
                myPlayerId,
                runWithBusy,
            } : null,
        };
    }, [
        selectedGame,
        isHost,
        effectiveIsHost,
        isJoined,
        roomInviteUrl,
        roomShowCodeInList,
        toggleShowCodeInList,
        playersList,
        myPlayerId,
        runWithBusy,
    ]);

    useEffect(() => {
        if (!waitingForApproval || !myJoinRequestId || !selectedGame) return undefined;
        const reqRef = ref(db, `rooms/${selectedGame}/joinRequests/${myJoinRequestId}`);
        const unsubscribe = onValue(reqRef, async (snapshot) => {
            if (!snapshot.exists()) {
                setWaitingForApproval(false);
                setMyJoinRequestId(null);
                setNameError(t('errors.joinRejected'));
                setJoinStatus('');
                return;
            }
            const reqData = snapshot.val();
            if (reqData?.status !== 'approved' || !reqData?.playerId) return;

            const playerId = reqData.playerId;
            const playerRef = ref(db, `rooms/${selectedGame}/players/${playerId}`);
            myPlayerIdRef.current = playerId;
            setMyPlayerId(playerId);
            setIsHost(false);
            joinGraceUntilRef.current = Date.now() + getJoinGraceMs();
            missingPlayerSinceRef.current = 0;
            await remove(reqRef);
            await completeGuestJoin(playerId, playerRef, authUser?.uid || null, performance.now());
        });
        return () => unsubscribe();
        // `t` celowo pominięte: zmiana języka nie może ponownie subskrybować listenera RTDB prośby o dołączenie.
        // eslint-disable-next-line react-hooks/exhaustive-deps -- t pominięte, by nie odnawiać subskrypcji onValue
    }, [
        waitingForApproval,
        myJoinRequestId,
        selectedGame,
        authUser,
        completeGuestJoin,
        myPlayerIdRef,
        joinGraceUntilRef,
        missingPlayerSinceRef,
        setWaitingForApproval,
        setMyJoinRequestId,
        setNameError,
        setJoinStatus,
        setMyPlayerId,
        setIsHost,
    ]);

    const handleJoin = async () => {
        if (isRateLimited('join', RATE_LIMITS_MS.join)) {
            setNameError(t('errors.joinTooFast'));
            return;
        }
        const joinStartedAt = performance.now();
        isLeavingVoluntarilyRef.current = false;
        setLobbyMessage('');
        setJoinStatus('');
        const currentAuthUid = authUser?.uid || null;
        const cleanedName = playerName.trim();
        if (cleanedName === '') {
            setNameError(t('errors.emptyName'));
            return;
        }
        if (!isHost && needsPasswordFromList(currentRoomJoinMode, guestJoinViaInvite) && !guestPasswordGranted) {
            setNameError(t('errors.emptyPassword'));
            return;
        }

        await runWithBusy(async () => {
        setJoinStatus(t('errors.joinConnecting'));
        const playersRef = ref(db, `rooms/${selectedGame}/players`);
        let data = cachedRoomRef.current.players;

        if (currentAuthUid) {
            const previousPresenceSnap = await get(ref(db, `${PRESENCE_INDEX_ROOT}/${currentAuthUid}`));
            const previousPresence = previousPresenceSnap.val();
            const previousRoomId = String(previousPresence?.roomId || '');
            const previousPlayerId = String(previousPresence?.playerId || '');
            if (previousRoomId && previousPlayerId) {
                await set(ref(db, `rooms/${previousRoomId}/players/${previousPlayerId}`), null);
                data = null;
                cachedRoomRef.current = { players: null, gameId: null, joinMode: 'public', admission: 'open', updatedAt: 0 };
            }
        }

        let roomMeta = {
            joinMode: cachedRoomRef.current.joinMode,
            admission: cachedRoomRef.current.admission,
            gameId: cachedRoomRef.current.gameId || selectedGameType,
            passwordHash: cachedRoomRef.current.passwordHash,
        };
        if (!data || Date.now() - cachedRoomRef.current.updatedAt > 1500) {
            setJoinStatus(t('errors.joinFetching'));
            const [playersSnap, meta] = await Promise.all([
                get(ref(db, `rooms/${selectedGame}/players`)),
                fetchRoomMeta(selectedGame),
            ]);
            data = playersSnap.val() || {};
            if (!meta?.gameId) {
                setNameError(t('errors.roomNotFound'));
                setJoinStatus('');
                return;
            }
            roomMeta = meta;
            const joinMode = meta.joinMode;
            const admission = meta.admission;
            cachedRoomRef.current = {
                players: data,
                joinMode,
                admission,
                gameId: meta.gameId || selectedGameType,
                passwordHash: meta.passwordHash,
                updatedAt: Date.now(),
            };
            setCurrentRoomJoinMode(joinMode);
            setRoomAdmission(admission);
            setIsRoomLocked(admission === 'closed');
        }

        let existingPlayerKey = null;
        if (currentAuthUid) {
            existingPlayerKey = Object.keys(data).find(
                (key) => data[key]?.authUid === currentAuthUid
            );
        }
        if (!existingPlayerKey) {
            existingPlayerKey = Object.keys(data).find(
                (key) => data[key].name?.toLowerCase() === cleanedName.toLowerCase()
            );
        }

        const isReconnect = !!existingPlayerKey;
        const roomForAccess = {
            joinMode: cachedRoomRef.current.joinMode,
            admission: cachedRoomRef.current.admission,
            isLocked: cachedRoomRef.current.admission === 'closed',
            isPrivate: cachedRoomRef.current.joinMode !== 'public',
            passwordHash: roomMeta.passwordHash,
        };

        if (!isReconnect && !isGameJoinEnabled(cmsConfig, roomMeta.gameId || selectedGameType, gameContent.games)) {
            setNameError(t('cms.gameDisabledMessage'));
            return;
        }

        if (isRoomClosedForNewPlayers(roomForAccess, guestJoinViaInvite, isReconnect)) {
            setNameError(t('errors.roomLocked'));
            return;
        }

        let targetPlayerRef;
        let finalIsHost = isHost;

        if (existingPlayerKey) {
            const existingPlayer = data[existingPlayerKey];
            const isSameAccount = currentAuthUid && existingPlayer.authUid === currentAuthUid;

            if (existingPlayer.isKicked) {
                setNameError(t('errors.kickedName'));
                return;
            }

            if (existingPlayer.isGuest) {
                setNameError(t('errors.guestNameTaken'));
                return;
            }

            if (existingPlayer.isOnline !== false && !isSameAccount) {
                setNameError(t('errors.nameTaken'));
                return;
            }

            targetPlayerRef = ref(db, `rooms/${selectedGame}/players/${existingPlayerKey}`);
            myPlayerIdRef.current = existingPlayerKey;
            setMyPlayerId(existingPlayerKey);
            finalIsHost = !!existingPlayer.isHost;
            setIsHost(finalIsHost);
        } else if (
            !isHost &&
            needsApprovalToJoin(roomForAccess, guestJoinViaInvite, false)
        ) {
            const requestRef = push(ref(db, `rooms/${selectedGame}/joinRequests`));
            await set(requestRef, {
                name: cleanedName,
                authUid: currentAuthUid,
                requestedAt: Date.now(),
                status: 'pending',
            });
            setMyJoinRequestId(requestRef.key);
            setWaitingForApproval(true);
            setJoinStatus('');
            setNameError('');
            setLastJoinResult(t('errors.joinRequestSent'));
            return;
        } else {
            const newPlayerRef = push(playersRef);
            targetPlayerRef = newPlayerRef;
            myPlayerIdRef.current = newPlayerRef.key;
            setMyPlayerId(newPlayerRef.key);
            if (isHost) {
                await update(ref(db), {
                    [`rooms/${selectedGame}/players/${newPlayerRef.key}`]: {
                        name: cleanedName,
                        authUid: currentAuthUid,
                        isHost: true,
                        isOnline: true,
                        isKicked: false,
                        joinedAt: Date.now(),
                        lastSeenAt: Date.now(),
                    },
                    [`rooms/${selectedGame}/gameState`]: null,
                }, { priority: true });
                isJoinedRef.current = true;
                setIsJoined(true);
                if (typeof window !== 'undefined') {
                    window.localStorage.setItem(LAST_ROOM_KEY, selectedGame);
                    setLastKnownRoomId(selectedGame);
                }
                setNameError('');
                joinGraceUntilRef.current = Date.now() + getJoinGraceMs();
                const elapsed = Math.round(performance.now() - joinStartedAt);
                setLastJoinResult(`Ostatnie wejście: ${elapsed} ms`);
                setJoinStatus('');
                try {
                    onDisconnect(targetPlayerRef).update({
                        isOnline: false,
                        leaveReason: 'disconnect',
                        leftAt: { '.sv': 'timestamp' },
                    });
                } catch (discErr) {
                    console.warn('[join] onDisconnect:', discErr);
                }
                if (currentAuthUid) {
                    await updatePresenceIndex(currentAuthUid, selectedGame, newPlayerRef.key);
                }
                recordNewPlayerJoin({
                    dedupeKey: `${selectedGame}:${newPlayerRef.key}`,
                });
                isJoiningRef.current = false;
                return;
            }
        }

        joinGraceUntilRef.current = Date.now() + getJoinGraceMs();
        missingPlayerSinceRef.current = 0;
        isJoiningRef.current = true;

        try {
            setJoinStatus(t('errors.joinSaving'));
            await set(targetPlayerRef, {
                name: cleanedName,
                authUid: currentAuthUid,
                isHost: finalIsHost,
                isOnline: true,
                isKicked: false,
                joinedAt: Date.now(),
                lastSeenAt: Date.now(),
            }, { priority: true });

            setJoinStatus(t('errors.joinVerifying'));
            const verify = await get(targetPlayerRef);
            if (!verify.val()?.name) {
                setNameError(t('errors.joinSaveFailed'));
                setLastJoinResult(t('errors.joinErrorRetry'));
                return;
            }

            try {
                onDisconnect(targetPlayerRef).update({
                    isOnline: false,
                    leaveReason: 'disconnect',
                    leftAt: { '.sv': 'timestamp' },
                });
            } catch (discErr) {
                console.warn('[join] onDisconnect:', discErr);
            }

            await completeGuestJoin(
                targetPlayerRef.key || existingPlayerKey,
                targetPlayerRef,
                currentAuthUid,
                joinStartedAt
            );
            if (!existingPlayerKey) {
                recordNewPlayerJoin({
                    dedupeKey: `${selectedGame}:${targetPlayerRef.key || ''}`,
                });
            }
        } catch (err) {
            console.error(err);
            joinGraceUntilRef.current = 0;
            setNameError(t('errors.joinFailed'));
            setLastJoinResult(t('errors.joinErrorConnection'));
            setJoinStatus('');
        } finally {
            isJoiningRef.current = false;
        }
        });
    };

    const openRoomAsGuest = useCallback(async (roomId, options = {}) => {
        const { joinViaInvite = false, fromList = false } = options;
        const normalizedRoomId = String(roomId || '')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '');
        if (!normalizedRoomId) return;
        const meta = await fetchRoomMeta(normalizedRoomId);
        if (!meta?.gameId) {
            setLobbyMessage(t('errors.roomClosed'));
            return;
        }
        const joinMode = meta.joinMode;
        if (fromList && !canJoinFromList(joinMode)) {
            setLobbyMessage(t('errors.roomInviteOnly'));
            return;
        }
        prefetchGameChunk(meta.gameId);
        setEntryRole('guest');
        setSelectedGame(normalizedRoomId);
        setSelectedGameType(meta.gameId);
        setIsHost(false);
        setIsJoined(false);
        setMyPlayerId(null);
        setLobbyMessage('');
        setShowAdminPanel(false);
        setCurrentRoomJoinMode(joinMode);
        setRoomAdmission(meta.admission);
        setRoomShowCodeInList(meta.showCodeInList);
        showCodeInListRef.current = meta.showCodeInList;
        setGuestRoomPassword('');
        setGuestPasswordError('');
        setGuestJoinViaInvite(joinViaInvite);
        setGuestPasswordGranted(
            joinViaInvite || joinMode !== 'password'
        );
        setWaitingForApproval(false);
        setMyJoinRequestId(null);
        cachedRoomRef.current = {
            ...cachedRoomRef.current,
            joinMode,
            admission: meta.admission,
            gameId: meta.gameId,
        };
    }, [
        t,
        cachedRoomRef,
        showCodeInListRef,
        setLobbyMessage,
        setEntryRole,
        setSelectedGame,
        setSelectedGameType,
        setIsHost,
        setIsJoined,
        setMyPlayerId,
        setShowAdminPanel,
        setCurrentRoomJoinMode,
        setRoomAdmission,
        setRoomShowCodeInList,
        setGuestRoomPassword,
        setGuestPasswordError,
        setGuestJoinViaInvite,
        setGuestPasswordGranted,
        setWaitingForApproval,
        setMyJoinRequestId,
    ]);

    const handleGuestRoomPassword = useCallback(async () => {
        if (!selectedGame) return;
        setGuestPasswordError('');
        const password = guestRoomPassword.trim();
        if (!isValidRoomPassword(password)) {
            setGuestPasswordError(
                `Hasło musi mieć ${MIN_ROOM_PASSWORD_LENGTH}–${MAX_ROOM_PASSWORD_LENGTH} znaków.`
            );
            return;
        }
        try {
            const meta = await fetchRoomMeta(selectedGame);
            if (meta?.joinMode !== 'password') {
                setGuestPasswordGranted(true);
                return;
            }
            const ok = await verifyRoomPassword(selectedGame, password, meta.passwordHash);
            if (!ok) {
                setGuestPasswordError(t('errors.wrongPassword'));
                return;
            }
            setGuestPasswordGranted(true);
        } catch {
            setGuestPasswordError('Nie udało się sprawdzić hasła. Spróbuj ponownie.');
        }
    }, [selectedGame, guestRoomPassword, t, setGuestPasswordError, setGuestPasswordGranted]);

    const handleJoinLastKnownGame = useCallback(async () => {
        const roomId = lastKnownRoomId.trim();
        if (!roomId) {
            setAuthStatus('Brak zapisanej gry do wznowienia.');
            return;
        }
        try {
            await openRoomAsGuest(roomId);
            setShowAccountCenter(false);
            setAuthStatus('');
        } catch {
            setAuthStatus('Nie udało się dołączyć do ostatniej gry.');
        }
    }, [lastKnownRoomId, openRoomAsGuest, setAuthStatus, setShowAccountCenter]);

    const createHostRoom = useCallback(async (rawGameId, options = {}) => {
        const { joinMode = 'public', password = '' } = options;
        const gameId = resolveGameId(rawGameId);
        if (!gameId) {
            setLobbyMessage(t('errors.unknownGame', { game: rawGameId }));
            return;
        }
        if (!isPlayableGameId(gameId)) {
            setLobbyMessage(getComingSoonMessage(gameId, t));
            return;
        }
        if (!isGameCreationEnabled(cmsConfig, gameId, gameContent.games)) {
            setLobbyMessage(t('cms.gameDisabledMessage'));
            return;
        }
        prefetchGameChunk(gameId);
        if (joinMode === 'password' && !isValidRoomPassword(password)) {
            setLobbyMessage(
                t('notifications.roomPasswordInvalid', {
                    min: MIN_ROOM_PASSWORD_LENGTH,
                    max: MAX_ROOM_PASSWORD_LENGTH,
                })
            );
            return;
        }
        if (isRateLimited('create-room', RATE_LIMITS_MS.createRoom)) {
            setLobbyMessage(t('notifications.rateLimitCreateRoom'));
            return;
        }
        await runWithBusy(async () => {
            try {
                let roomCode = generateRoomCode();
                for (let attempt = 0; attempt < 8; attempt += 1) {
                    const existsSnap = await get(ref(db, `rooms/${roomCode}`)); 
                    if (!existsSnap.exists()) break;
                    roomCode = generateRoomCode();
                }
                const finalExistsSnap = await get(ref(db, `rooms/${roomCode}`));
                if (finalExistsSnap.exists()) {
                    setLobbyMessage(t('notifications.roomCodeFailed'));
                    return;
                }
                const now = Date.now();
                const passwordHash = joinMode === 'password'
                    ? await hashRoomPassword(roomCode, password)
                    : null;
                const showCodeInList = defaultShowCodeInList(joinMode);
                await update(ref(db), {
                    [`rooms/${roomCode}`]: {
                        gameId,
                        joinMode,
                        admission: 'open',
                        showCodeInList,
                        ...(passwordHash ? { passwordHash } : {}),
                        createdAt: now,
                        gameState: null,
                        settings: null,
                    },
                    [roomPublicPath(roomCode)]: buildRoomPublicEntry({
                        gameId,
                        joinMode,
                        admission: 'open',
                        onlineCount: 0,
                        pendingCount: 0,
                        showCodeInList,
                        updatedAt: now,
                    }),
                });
                cachedRoomRef.current = {
                    players: null,
                    gameId,
                    joinMode,
                    admission: 'open',
                    updatedAt: now,
                };
                showCodeInListRef.current = showCodeInList;
                setCurrentRoomJoinMode(joinMode);
                setRoomAdmission('open');
                setRoomShowCodeInList(showCodeInList);
                setGuestPasswordGranted(true);
                setGuestJoinViaInvite(false);
                setHostRoomPassword('');
                prefetchGameChunk(gameId);
                setEntryRole('host');
                setSelectedGame(roomCode);
                setSelectedGameType(gameId);
                setIsHost(true);
                setLobbyMessage('');
                recordRoomCreated(gameId);
            } catch (err) {
                console.error('[createHostRoom]', err);
                const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
                if (code.includes('PERMISSION_DENIED')) {
                    setLobbyMessage(t('notifications.roomCreatePermissionDenied'));
                } else {
                    setLobbyMessage(t('notifications.roomCreateFailed'));
                }
            }
        });
    }, [
        cmsConfig,
        gameContent.games,
        runWithBusy,
        isRateLimited,
        t,
        cachedRoomRef,
        showCodeInListRef,
        setLobbyMessage,
        setCurrentRoomJoinMode,
        setRoomAdmission,
        setRoomShowCodeInList,
        setGuestPasswordGranted,
        setGuestJoinViaInvite,
        setHostRoomPassword,
        setEntryRole,
        setSelectedGame,
        setSelectedGameType,
        setIsHost,
    ]);

    const kickPlayer = useCallback(async (playerId) => {
        if (!selectedGame || !myPlayerId) return;
        if (isRateLimited(`kick:${selectedGame}`, RATE_LIMITS_MS.kick)) {
            setLobbyMessage(t('notifications.rateLimitKick'));
            return;
        }
        await runWithBusy(async () => {
            try {
                const meSnap = await get(ref(db, `rooms/${selectedGame}/players/${myPlayerId}`));
                if (!meSnap.val()?.isHost) {
                    alert(t('notifications.onlyHostCanKick'));
                    return;
                }
                const targetRef = ref(db, `rooms/${selectedGame}/players/${playerId}`);
                const targetSnap = await get(targetRef);
                const target = targetSnap.val();
                if (!target) return;
                if (target.isHost) {
                    alert(t('notifications.cannotKickHost'));
                    return;
                }

                await update(targetRef, { isKicked: true, isOnline: false });

                if (target.isOnline === false) {
                    await remove(targetRef);
                } else {
                    window.setTimeout(async () => {
                        try {
                            const again = await get(targetRef);
                            if (again.val()?.isKicked) await remove(targetRef);
                        } catch {
                            /* backup cleanup */
                        }
                    }, 3000);
                }
                if (target.authUid) {
                    await clearPresenceIndex(target.authUid);
                }

                setLobbyMessage(t('notifications.hostKicked', {
                    name: target.name || t('common.player'),
                }));

                if (selectedGameType) {
                    try {
                        await runKickSyncAfterRemove(selectedGame, selectedGameType);
                    } catch (syncErr) {
                        console.warn(`[${selectedGameType}] sync after kick:`, syncErr);
                    }
                }
            } catch (err) {
                console.error(err);
                alert(t('notifications.kickErrorConnection'));
            }
        });
    }, [selectedGame, selectedGameType, myPlayerId, runWithBusy, clearPresenceIndex, isRateLimited, setLobbyMessage, t]);

    const adminKick = useCallback(async (gameId, playerKey) => {
        if (isAdminRateLimited(`admin-kick:${gameId}`, RATE_LIMITS_MS.adminMutation)) {
            setLobbyMessage(t('admin.rateLimitAdminKick'));
            return;
        }
        try {
            const snap = await get(ref(db, `rooms/${gameId}/players/${playerKey}`));
            const p = snap.val();
            if (!p) {
                alert(t('admin.playerNotFound'));
                return;
            }
            // Admin powinien móc usunąć dowolnego gracza natychmiast
            await remove(ref(db, `rooms/${gameId}/players/${playerKey}`));
            if (p.authUid) {
                await clearPresenceIndex(p.authUid);
            }
            setLobbyMessage(t('admin.adminKicked', {
                name: p.name || playerKey,
                roomId: gameId,
            }));

            const roomSnap = await get(ref(db, `rooms/${gameId}`));
            const kickedGameId = roomSnap.val()?.gameId;
            if (kickedGameId) {
                try {
                    await runKickSyncAfterRemove(gameId, kickedGameId);
                } catch (syncErr) {
                    console.warn(`[${kickedGameId}] sync after admin kick:`, syncErr);
                }
            }
        } catch (e) {
            console.error(e);
            alert(t('admin.kickError'));
        }
    }, [clearPresenceIndex, isAdminRateLimited, setLobbyMessage, t]);

    const adminDeleteRoom = useCallback(async (roomId) => {
        await runWithBusy(async () => {
            try {
                await update(ref(db), roomDeleteUpdates(roomId));
                setLobbyMessage(t('admin.roomDeleted', { roomId }));
            } catch (e) {
                console.error(e);
                alert(t('admin.roomDeleteError'));
            }
        });
    }, [runWithBusy, setLobbyMessage, t]);

    const canCloseRoom = useCallback(() => resolveCanCloseRoom({
        gameId: selectedGameType,
        effectiveIsHost,
        hasAdminPowers,
    }), [selectedGameType, effectiveIsHost, hasAdminPowers]);

    const leavePlayerFromRoom = useCallback((roomId, playerId) => {
        if (!roomId || !playerId) return;
        onDisconnect(ref(db, `rooms/${roomId}/players/${playerId}`)).cancel();
        remove(ref(db, `rooms/${roomId}/players/${playerId}`));
    }, []);

    const finalizeLocalExit = useCallback(() => {
        if (authUser?.uid) {
            void clearPresenceIndex(authUser.uid);
        }
        leaveToLobby({ keepEntryRole: true });
    }, [authUser, clearPresenceIndex, leaveToLobby]);

    const executeCloseRoom = useCallback(async (closingRoomId, closingPlayerId) => {
        isLeavingVoluntarilyRef.current = true;
        await runWithBusy(async () => {
            try {
                const playersSnap = await get(ref(db, `rooms/${closingRoomId}/players`));
                const playersData = playersSnap.val() || {};
                await update(ref(db), buildFullRoomCloseUpdates(
                    closingRoomId,
                    playersData,
                    closingPlayerId
                ));
            } catch (err) {
                console.error('[closeRoom]', err);
                setLobbyMessage(t('notifications.roomCloseFailed'));
            } finally {
                finalizeLocalExit();
            }
        });
    }, [runWithBusy, finalizeLocalExit, isLeavingVoluntarilyRef, setLobbyMessage, t]);

    /** Pre-join: wstecz / anuluj prośbę. Po joinie: gość wychodzi; host/manager zamyka pokój (bez duchów). */
    const handleBackToMenu = useCallback(() => {
        const roomId = selectedGame;
        const playerId = myPlayerId;
        const wasHostBeforeJoin = isHost && !isJoined && roomId;
        isLeavingVoluntarilyRef.current = true;

        if (playerId && roomId && isJoined) {
            if (canCloseRoom()) {
                void executeCloseRoom(roomId, playerId);
                return;
            }
            leavePlayerFromRoom(roomId, playerId);
            finalizeLocalExit();
            return;
        }

        if (playerId && roomId) {
            leavePlayerFromRoom(roomId, playerId);
        } else if (myJoinRequestId && roomId) {
            void update(ref(db), buildJoinRequestRemoveUpdates(roomId, myJoinRequestId));
        } else if (wasHostBeforeJoin) {
            void update(ref(db), roomDeleteUpdates(roomId));
        }

        finalizeLocalExit();
    }, [
        isLeavingVoluntarilyRef,
        myPlayerId,
        myJoinRequestId,
        selectedGame,
        isHost,
        isJoined,
        canCloseRoom,
        executeCloseRoom,
        leavePlayerFromRoom,
        finalizeLocalExit,
    ]);

    const handleCloseRoom = useCallback(async () => {
        if (!selectedGame || !myPlayerId) {
            handleBackToMenu();
            return;
        }
        await executeCloseRoom(selectedGame, myPlayerId);
    }, [selectedGame, myPlayerId, handleBackToMenu, executeCloseRoom]);

    /** Wyjście z gry: manager/host zamyka pokój, gość tylko siebie. */
    const handleLeaveRoom = useCallback(() => {
        if (canCloseRoom()) {
            void handleCloseRoom();
            return;
        }
        handleBackToMenu();
    }, [canCloseRoom, handleCloseRoom, handleBackToMenu]);
    return {
        leaveToLobby,
        updatePresenceIndex,
        clearPresenceIndex,
        completeGuestJoin,
        approveJoinRequest,
        rejectJoinRequest,
        approveAllJoinRequests,
        cycleRoomAdmission,
        toggleShowCodeInList,
        hostShareOptions,
        handleJoin,
        openRoomAsGuest,
        handleGuestRoomPassword,
        handleJoinLastKnownGame,
        createHostRoom,
        kickPlayer,
        adminKick,
        adminDeleteRoom,
        handleBackToMenu,
        handleCloseRoom,
        handleLeaveRoom,
    };
}
