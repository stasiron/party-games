/** Kwadratowe sloty (% karty): różne rozmiary, bez nachodzenia (z marginesem na obrót). */
export const DUBLET_EIGHT_SYMBOL_LAYOUT = [
    { x: 50, y: 28, size: 24, rotate: -10 },
    { x: 73, y: 56, size: 22, rotate: 8 },
    { x: 49, y: 72, size: 20, rotate: -6 },
    { x: 26, y: 56, size: 19, rotate: 12 },
    { x: 26, y: 34, size: 18, rotate: -8 },
    { x: 73, y: 33, size: 17, rotate: 5 },
    { x: 70, y: 78, size: 16, rotate: -12 },
    { x: 29, y: 76, size: 15, rotate: 9 },
];

function hashString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i += 1) {
        hash = ((hash * 31) + str.charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
}

function shuffledSlotOrder(cardId, count) {
    const order = Array.from({ length: count }, (_, index) => index);
    let seed = hashString(cardId || 'dublet');
    for (let i = count - 1; i > 0; i -= 1) {
        seed = ((seed * 1103515245) + 12345) & 0x7fffffff;
        const j = seed % (i + 1);
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
}

/** Fallback dla talii legacy (≠8 symboli). */
function fallbackRadialLayout(symbolCount) {
    const sizes = [22, 20, 18, 17, 16, 15, 14, 13];
    return Array.from({ length: symbolCount }, (_, index) => {
        const angle = ((2 * Math.PI * index) / symbolCount) - (Math.PI / 2);
        const radius = symbolCount <= 4 ? 28 : symbolCount <= 6 ? 30 : 32;
        return {
            x: 50 + radius * Math.cos(angle),
            y: 50 + radius * Math.sin(angle),
            size: sizes[index % sizes.length],
            rotate: ((index * 37) + (symbolCount * 11)) % 40 - 20,
        };
    });
}

export function getDubletSymbolLayouts(symbolCount, cardId = '') {
    if (symbolCount !== DUBLET_EIGHT_SYMBOL_LAYOUT.length) {
        return fallbackRadialLayout(symbolCount);
    }
    const slotOrder = shuffledSlotOrder(cardId, symbolCount);
    return slotOrder.map((slotIndex) => DUBLET_EIGHT_SYMBOL_LAYOUT[slotIndex]);
}
