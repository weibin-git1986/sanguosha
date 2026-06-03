import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const testFiles = [
    path.join(__dirname, 'server/src/utils/Utils.js'),
    path.join(__dirname, 'server/src/models/Deck.js'),
    path.join(__dirname, 'server/src/models/Player.js'),
    path.join(__dirname, 'server/src/services/GameEngine.js'),
    path.join(__dirname, 'server/src/services/SkillExecutor.js')
];

for (const file of testFiles) {
    try {
        console.log(`Testing ${file}...`);
        await import('file://' + file.replace(/\\/g, '/'));
        console.log('✓ OK');
    } catch (e) {
        console.error('✗ ERROR:', e.message);
        console.error(e.stack);
    }
}
