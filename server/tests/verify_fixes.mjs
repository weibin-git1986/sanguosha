// 验证 server 关键模块可正常导入，并测试 SecureRandom 的基本行为
import { secureShuffle, secureShuffledCopy, secureSample } from '../src/utils/SecureRandom.js';
import { Deck } from '../src/models/Deck.js';
import { RoomManager } from '../src/services/RoomManager.js';
import { GameEngine } from '../src/services/GameEngine.js';
import { logger } from '../src/utils/Logger.js';

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  } else {
    console.log('PASS:', msg);
  }
}

// 1. SecureRandom 基础
const arr = [1, 2, 3, 4, 5];
const shuffled = secureShuffledCopy(arr);
assert(shuffled.length === 5, 'secureShuffledCopy 长度保持');
assert([...arr].sort().join(',') === [...shuffled].sort().join(','), 'secureShuffledCopy 元素保持');
assert(arr.join(',') === '1,2,3,4,5', 'secureShuffledCopy 不修改原数组');

const sample = secureSample([1, 2, 3, 4, 5], 3);
assert(sample.length === 3, 'secureSample 长度正确');
const empty = secureSample([1, 2], -1);
assert(empty.length === 0, 'secureSample n<=0 返回空');

const noShuffle = secureShuffledCopy([1]);
assert(noShuffle.length === 1, 'secureShuffledCopy 单元素');

// 2. Deck 加载和洗牌
const deck = new Deck();
deck.shuffle();
assert(deck.cards.length > 0, 'Deck.shuffle 不丢失牌');

// 3. RoomManager 加载
const rm = new RoomManager();
assert(typeof rm.createRoom === 'function', 'RoomManager.createRoom 存在');

// 4. GameEngine 加载
const engine = new GameEngine('test-room');
assert(typeof engine.initGame === 'function', 'GameEngine.initGame 存在');

// 5. Logger
logger.info('test log message');
logger.error({ handCards: ['hidden', 'cards'] }, 'should redact');

console.log('\n=== 所有验证通过 ===');
