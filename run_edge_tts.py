import sys
sys.argv = ['edge-tts', '--text', '你好，这是测试语音。', '--voice', 'zh-CN-YunjianNeural', '--write-media', 'test_voice.mp3']

from edge_tts import main
main()
