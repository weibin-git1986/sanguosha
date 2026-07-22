import os
import re

base = r'e:\WB\CODE\kimi_sanguosha\server\src\skills\skills'

# 收集所有 .js 文件
convert_skills = ['wusheng', 'longdan', 'qixi', 'guose', 'lianhuan', 'luanji', 'tianyi', 'jieyin', 'niepan', 'luanwu', 'fencheng', 'jijiu', 'jiushi']
for name in sorted(os.listdir(base)):
    if not name.endswith('.js'):
        continue
    if not any(s in name.lower() for s in convert_skills):
        continue
    path = os.path.join(base, name)
    with open(path, 'r', encoding='utf-8') as fp:
        content = fp.read()
    has_isConvert = '_isConvert = true' in content or 'isConvert = true' in content or 'isConvert { return true' in content or '_isConvert = true' in content
    has_getConvertTo = 'getConvertTo(' in content
    has_getConvertibleCards = 'getConvertibleCards(' in content
    has_canConvert = 'canConvert(' in content
    print(f'{name}: isConvert={has_isConvert}, canConvert={has_canConvert}, getConvertibleCards={has_getConvertibleCards}, getConvertTo={has_getConvertTo}')
