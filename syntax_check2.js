const fs = require('fs');
const content = fs.readFileSync('e:\\WB\\CODE\\kimi_sanguosha\\js\\core\\Game.js', 'utf-8');
const stubbed = content
  .replace(/typeof\s+module\s*!==\s*'undefined'/g, 'false')
  .replace(/typeof\s+module\s*!==\s*"undefined"/g, 'false');
try {
  new Function(stubbed);
  console.log('OK');
} catch (e) {
  console.log('FAIL:', e.message);
  // Try to find the line number from the error message
  const m = e.message.match(/line\s+(\d+)|at\s+line\s+(\d+)/);
  if (m) {
    const lineNum = parseInt(m[1] || m[2]);
    const lines = stubbed.split('\n');
    console.log('Around line', lineNum);
    for (let i = Math.max(0, lineNum - 5); i < Math.min(lines.length, lineNum + 5); i++) {
      console.log((i+1) + ': ' + lines[i]);
    }
  }
}
