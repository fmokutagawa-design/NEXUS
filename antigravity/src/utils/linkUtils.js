function bracketPositions(text, bracket) {
    const positions = [];
    for (let index = text.indexOf(bracket); index !== -1; index = text.indexOf(bracket, index + 1)) {
        positions.push(index);
    }
    return positions;
}

function lowerBound(positions, index) {
    let start = 0;
    let end = positions.length;
    while (start < end) {
        const mid = Math.floor((start + end) / 2);
        if (positions[mid] < index) start = mid + 1;
        else end = mid;
    }
    return start;
}

function isInsideLink(index, opens, closes) {
    // The previous delimiter must end before this occurrence. Preserve the
    // handling of nested and unfinished brackets in the original scanner.
    const lastOpen = opens[lowerBound(opens, index - 1) - 1] ?? -1;
    const lastClose = closes[lowerBound(closes, index - 1) - 1] ?? -1;
    if (lastOpen <= lastClose) return false;
    const nextClose = closes[lowerBound(closes, index)];
    const nextOpen = opens[lowerBound(opens, index)] ?? Infinity;
    return nextClose !== undefined && nextClose < nextOpen;
}

/** Find unlinked file names with their UTF-16 offsets in the manuscript. */
export function findUnlinkedMentions(text, allFiles) {
    if (!text || !allFiles) return [];

    const fileNames = new Set(allFiles
        .filter(file => file?.name)
        .map(file => file.name.replace(/\.[^/.]+$/, ''))
        .filter(name => name.length >= 2));
    const opens = bracketPositions(text, '[[');
    const closes = bracketPositions(text, ']]');
    const mentions = [];
    for (const term of fileNames) {
        for (let index = text.indexOf(term); index !== -1; index = text.indexOf(term, index + term.length)) {
            if (!isInsideLink(index, opens, closes)) mentions.push({ term, index });
        }
    }

    // Keep the earliest non-overlapping match, preferring longer names at the same position.
    mentions.sort((left, right) => left.index - right.index || right.term.length - left.term.length);
    const results = [];
    let coveredUntil = 0;
    for (const mention of mentions) {
        const { term, index } = mention;
        if (index < coveredUntil) continue;
        coveredUntil = index + term.length;
        const context = text.slice(Math.max(0, index - 10), coveredUntil + 10);
        results.push({ term, index, context: `...${context}...` });
    }
    return results;
}
