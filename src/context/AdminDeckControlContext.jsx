import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import AdminDeckControlPanel from '../components/AdminDeckControlPanel';

const AdminDeckControlContext = createContext(null);

export function AdminDeckControlProvider({ children }) {
    const [panelProps, setPanelProps] = useState(null);
    const value = useMemo(() => ({ panelProps, setPanelProps }), [panelProps]);
    return (
        <AdminDeckControlContext.Provider value={value}>
            {children}
        </AdminDeckControlContext.Provider>
    );
}

/** Rejestruje props panelu — renderuje się na dole RoomScreen (pod graczami). */
export function AdminDeckControlRegistration({
    roomData,
    roomId,
    gameId,
    myPlayerId,
    tablePlayers,
    previewContent,
    contentByCategory = null,
    safeMode = false,
    deckSkipOptions = {},
    busy = false,
}) {
    const ctx = useContext(AdminDeckControlContext);

    useEffect(() => {
        if (!ctx?.setPanelProps) return undefined;
        ctx.setPanelProps({
            roomData,
            roomId,
            gameId,
            myPlayerId,
            tablePlayers,
            previewContent,
            contentByCategory,
            safeMode,
            deckSkipOptions,
            busy,
        });
        return () => ctx.setPanelProps(null);
    }, [
        ctx,
        roomData,
        roomId,
        gameId,
        myPlayerId,
        tablePlayers,
        previewContent,
        contentByCategory,
        safeMode,
        deckSkipOptions,
        busy,
    ]);

    return null;
}

export function AdminDeckControlOutlet() {
    const ctx = useContext(AdminDeckControlContext);
    if (!ctx?.panelProps) return null;
    return <AdminDeckControlPanel {...ctx.panelProps} />;
}
