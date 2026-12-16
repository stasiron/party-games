import { useMemo } from 'react';
import { getDubletSymbolLayouts } from './dubletSymbolLayout';

function DubletCardFace({
    card,
    size = 'md',
    onSymbolClick,
    clickable = false,
    highlightSymbol = null,
    disabled = false,
    label,
}) {
    const symbols = card?.symbols || [];
    const layouts = useMemo(
        () => getDubletSymbolLayouts(symbols.length, card?.id),
        [symbols.length, card?.id]
    );

    if (!symbols.length) {
        return (
            <div className={`dublet-card-face dublet-card-face--${size} dublet-card-face--empty`}>
                <span className="dublet-card-face__placeholder">?</span>
            </div>
        );
    }

    return (
        <div className={`dublet-card-face dublet-card-face--${size}`}>
            {label ? <p className="dublet-card-face__label">{label}</p> : null}
            <div className="dublet-card-face__symbols" aria-hidden={!clickable}>
                {symbols.map((symbol, index) => {
                    const layout = layouts[index];
                    const isHighlight = highlightSymbol === symbol;
                    const Tag = clickable && onSymbolClick ? 'button' : 'span';
                    return (
                        <Tag
                            key={`${symbol}-${index}`}
                            type={Tag === 'button' ? 'button' : undefined}
                            className={`dublet-card-face__symbol ${isHighlight ? 'dublet-card-face__symbol--hit' : ''}`}
                            style={{
                                left: `${layout.x}%`,
                                top: `${layout.y}%`,
                                width: `${layout.size}%`,
                                '--dublet-rotate': `${layout.rotate}deg`,
                            }}
                            disabled={Tag === 'button' ? disabled : undefined}
                            onClick={Tag === 'button' ? () => onSymbolClick(symbol) : undefined}
                            aria-label={symbol}
                        >
                            <span className="dublet-card-face__symbol-emoji" aria-hidden="true">
                                {symbol}
                            </span>
                        </Tag>
                    );
                })}
            </div>
        </div>
    );
}

export default DubletCardFace;
