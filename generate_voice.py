#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
语音生成器 - 将文本转换为男生MP3
"""

import asyncio
import edge_tts

# 中文男声音色
MALE_VOICES = {
    "yunjian": "zh-CN-YunjianNeural",
    "yunxi": "zh-CN-YunxiNeural",
    "yunyang": "zh-CN-YunyangNeural",
    "yunhao": "zh-CN-YunhaoNeural",
    "yunye": "zh-CN-YunyeNeural",
}

async def generate_voice(text, output_file, voice_key="yunjian"):
    """生成语音"""
    voice = MALE_VOICES.get(voice_key, "zh-CN-YunjianNeural")
    communicate = edge_tts.Communicate(text, voice)
    await communicate.save(output_file)
    print(f"✓ 语音已生成: {output_file}")
    print(f"  使用音色: {voice_key}")
    print(f"  文本长度: {len(text)} 字符")

if __name__ == "__main__":
    text = "你好，这是测试语音。"
    output_file = "test_voice.mp3"
    voice_key = "yunjian"
    
    asyncio.run(generate_voice(text, output_file, voice_key))
