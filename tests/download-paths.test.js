const assert = require('node:assert/strict');
const test = require('node:test');
const { safePathComponent } = require('../download-paths');

test('makes the reported album name usable as a Windows directory', () => {
    assert.equal(safePathComponent('Wanna Know Me? (Too Bad)'), 'Wanna Know Me？ (Too Bad)');
    assert.equal(safePathComponent('星星不愿入睡OST'), '星星不愿入睡OST');
});

test('replaces invalid characters without creating extra path components', () => {
    assert.equal(safePathComponent('0:00:01'), '0：00：01');
    assert.equal(safePathComponent('A/B\\C<"D">|*\u0000\u001f'), 'A／B＼C＜＂D＂＞｜＊__');
});

test('handles trailing dots, empty components and Windows device names', () => {
    assert.equal(safePathComponent('  Title . . '), 'Title');
    assert.equal(safePathComponent('..'), '_');
    assert.equal(safePathComponent(''), '_');
    assert.equal(safePathComponent('NUL.txt'), '_NUL.txt');
    assert.equal(safePathComponent('com¹'), '_com¹');
    assert.equal(safePathComponent('lpt9. '), '_lpt9');
});
