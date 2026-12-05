const replacements = {
    '<': '＜',
    '>': '＞',
    ':': '：',
    '"': '＂',
    '/': '／',
    '\\': '＼',
    '|': '｜',
    '?': '？',
    '*': '＊',
};

function safePathComponent(value) {
    const name = value.trim()
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, character => replacements[character] || '_')
        .replace(/[. ]+$/, '');

    if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name)) {
        return `_${name}`;
    }

    return name || '_';
}

module.exports = { safePathComponent };
