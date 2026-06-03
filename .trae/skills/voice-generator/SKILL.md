---
name: "voice-generator"
description: "将输入的文本转换为男生语音并保存为MP3文件。Invoke when user wants to convert text to male voice audio or generate MP3 from text."
---

# 语音生成技能 (Voice Generator)

## 功能
将用户输入的文本转换为男生语音，并保存为MP3文件。

## 使用方法

### 1. 使用 Python 的 pyttsx3 库

```python
import pyttsx3

def text_to_speech(text, output_file="output.mp3"):
    """将文本转换为男生语音并保存为MP3"""
    # 初始化语音引擎
    engine = pyttsx3.init()
    
    # 获取可用的语音
    voices = engine.getProperty('voices')
    
    # 设置男生语音（通常 voices[0] 是男声）
    engine.setProperty('voice', voices[0].id)
    
    # 设置语速（可选）
    engine.setProperty('rate', 150)
    
    # 设置音量（可选，范围 0.0-1.0）
    engine.setProperty('volume', 0.9)
    
    # 保存为文件
    engine.save_to_file(text, output_file)
    engine.runAndWait()
    
    print(f"语音已保存到: {output_file}")

# 使用示例
text = "你好，这是测试语音。"
text_to_speech(text, "output.mp3")
```

### 2. 使用 edge-tts 库 (推荐，质量更高)

```python
import asyncio
import edge_tts

async def text_to_speech_edge(text, output_file="output.mp3", voice="zh-CN-YunjianNeural"):
    """使用 Edge TTS 将文本转换为男生语音"""
    # 中文男声选项:
    # zh-CN-YunjianNeural - 男声
    # zh-CN-YunxiNeural - 男声
    # zh-CN-YunyangNeural - 新闻男声
    
    communicate = edge_tts.Communicate(text, voice)
    await communicate.save(output_file)
    print(f"语音已保存到: {output_file}")

# 使用示例
text = "你好，这是测试语音。"
asyncio.run(text_to_speech_edge(text, "output.mp3"))
```

## 安装依赖

```bash
# 方案1: pyttsx3
pip install pyttsx3

# 方案2: edge-tts (推荐)
pip install edge-tts
```

## 可用中文男声列表 (edge-tts)

- `zh-CN-YunjianNeural` - 云健，年轻男声
- `zh-CN-YunxiNeural` - 云希，年轻男声
- `zh-CN-YunyangNeural` - 云扬，新闻播报风格男声
- `zh-CN-YunhaoNeural` - 云皓，男声
- `zh-CN-YunyeNeural` - 云野，中年男声

## 完整示例脚本

```python
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
语音生成器 - 将文本转换为男生MP3
"""

import asyncio
import argparse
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

def main():
    parser = argparse.ArgumentParser(description="文本转语音工具")
    parser.add_argument("text", help="要转换的文本")
    parser.add_argument("-o", "--output", default="output.mp3", help="输出文件名")
    parser.add_argument("-v", "--voice", default="yunjian", 
                       choices=list(MALE_VOICES.keys()), help="选择音色")
    
    args = parser.parse_args()
    
    asyncio.run(generate_voice(args.text, args.output, args.voice))

if __name__ == "__main__":
    main()
```

## 使用示例

```bash
# 基本使用
python voice_generator.py "你好，世界"

# 指定输出文件和音色
python voice_generator.py "你好，世界" -o hello.mp3 -v yunyang

# 使用不同音色
python voice_generator.py "这是一段测试语音" -v yunxi
```
