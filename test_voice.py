#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import asyncio
import edge_tts

async def generate_voice():
    text = '你好，这是测试语音。'
    voice = 'zh-CN-YunjianNeural'
    output_file = 'test_voice.mp3'
    
    print('正在生成语音...')
    print(f'文本: {text}')
    print(f'音色: {voice}')
    print(f'输出文件: {output_file}')
    
    try:
        communicate = edge_tts.Communicate(text, voice)
        await communicate.save(output_file)
        print(f'语音已生成: {output_file}')
    except Exception as e:
        print(f'错误: {e}')
        import traceback
        traceback.print_exc()

if __name__ == '__main__':
    asyncio.run(generate_voice())
