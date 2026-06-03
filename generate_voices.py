#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
三国杀卡牌语音生成器
批量生成卡牌语音文件
"""

import asyncio
import os
import edge_tts

# 中文男声音色
VOICE = "zh-CN-YunjianNeural"  # 云健，年轻男声

# 卡牌语音映射
CARD_VOICES = {
    # 原有卡牌
    'sha': '杀',
    'shan': '闪',
    'juedou': '决斗',
    'wanjian': '万箭',
    'nanman': '南蛮',
    'shunshou': '顺',
    'guohe': '拆',
    'wuzhong': '无中',
    'taoyuan': '桃园',
    'wugu': '五谷丰登',
    'tiesuo': '铁索',
    'wuxie': '无懈',
    # 新增卡牌
    'lebusishu': '乐',
    'bingliang': '兵粮',
    'huogong': '火攻',
    'huosha': '火杀',
    'leisha': '雷杀',
}

OUTPUT_DIR = "assets/sounds/voice"


async def generate_voice(card_key, text, output_file):
    """生成单个语音文件"""
    communicate = edge_tts.Communicate(text, VOICE)
    await communicate.save(output_file)
    print(f"✓ 已生成: {os.path.basename(output_file)} ({text})")


async def main():
    """主函数"""
    print("=" * 50)
    print("三国杀卡牌语音生成器")
    print("=" * 50)
    print()
    
    # 确保输出目录存在
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    
    # 生成所有语音文件
    tasks = []
    for card_key, text in CARD_VOICES.items():
        output_file = os.path.join(OUTPUT_DIR, f"{card_key}.mp3")
        
        # 如果文件已存在，跳过
        if os.path.exists(output_file):
            print(f"⊘ 已存在: {card_key}.mp3 ({text})")
            continue
        
        task = generate_voice(card_key, text, output_file)
        tasks.append(task)
    
    if tasks:
        print(f"\n正在生成 {len(tasks)} 个语音文件...")
        print()
        await asyncio.gather(*tasks)
        print()
        print(f"✓ 语音生成完成！")
    else:
        print("\n所有语音文件已存在，无需生成。")
    
    print()
    print(f"输出目录: {OUTPUT_DIR}")
    print("=" * 50)


if __name__ == "__main__":
    asyncio.run(main())
