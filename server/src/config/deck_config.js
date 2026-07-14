/**
 * 服务端牌堆配置（从 shared 层导入，确保双端数据一致）
 *
 * 数据源：shared/deck_config.js（基于官方牌堆完整数据）
 * 花色格式：小写字符串（heart/spade/diamond/club），与服务端 Utils.SUIT_TO_SYMBOL 一致
 */
export { DECK_CONFIG } from '../../../shared/deck_config.js';
