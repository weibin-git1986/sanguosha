#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
三国杀语音批量生成器
将卡牌名称转换为语音文件
"""

import asyncio
import os
import edge_tts

# 语音配置
VOICE = "zh-CN-YunjianNeural"  # 男声
OUTPUT_DIR = "assets/sounds/voice"

# 卡牌语音映射
CARDS = {
    "sha.mp3": "杀",
    "shan.mp3": "闪",
    "juedou.mp3": "决斗",
    "wanjian.mp3": "万箭齐发",
    "nanman.mp3": "南蛮入侵",
    "shunshou.mp3": "顺手牵羊",
    "guohe.mp3": "过河拆桥",
    "wuzhong.mp3": "无中生有",
    "taoyuan.mp3": "桃园结义",
    "tiesuo.mp3": "铁索连环",
    "wuxie.mp3": "无懈可击",
}

async def generate_voice(text, output_file):
    """生成单个语音文件"""
    try:
        communicate = edge_tts.Communicate(text, VOICE)
        await communicate.save(output_file)
        print(f"✓ 已生成: {output_file} -> '{text}'")
        return True
    except Exception as e:
        print(f"✗ 失败: {output_file} -> 错误: {e}")
        return False

async def generate_all_voices():
    """批量生成所有语音"""
    # 确保输出目录存在
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    print(f"输出目录: {OUTPUT_DIR}")
    print(f"使用音色: {VOICE}")
    print("-" * 50)
    
    success_count = 0
    fail_count = 0
    
    for filename, text in CARDS.items():
        output_path = os.path.join(OUTPUT_DIR, filename)
        if await generate_voice(text, output_path):
            success_count += 1
        else:
            fail_count += 1
    
    print("-" * 50)
    print(f"生成完成: 成功 {success_count} 个, 失败 {fail_count} 个")

if __name__ == "__main__":
    print("=" * 50)
    print("三国杀语音批量生成器")
    print("=" * 50)
    asyncio.run(generate_all_voices())
