#!/usr/bin/env python3
"""P29a 修复批 commit"""
import subprocess, os
os.chdir(r'e:\WB\CODE\kimi_sanguosha')

subprocess.run(['git', 'add', 'server/src/services/TurnManager.js', 'server/src/services/DrawPhaseSystem.js'], capture_output=True)

commit_msg = ('P29a 修复：解除编排器循环与链式阶段调用的冲突\n'
    '\n'
    '- 根因：编排器 for phase in phaseRegistry 循环在外部遍历所有阶段，\n'
    '  但 executeJudgePhase 内部已链式调用后续阶段，导致双倍执行风险\n'
    '- 修复：startTurn 改为直接调用 executeJudgePhase(currentPlayer) 作为链式入口\n'
    '  不再使用编排器循环（扩展点保留在 startTurn 入口和各阶段方法内部）\n'
    '- 清理死代码 _activePhaseList / _processExtraTurnQueue\n'
    '- DrawPhaseSystem：保留 skipDrawPhasePlayers 检查（有直接调用方/单元测试）\n'
    '- 审计确认：乐不思蜀/兵粮寸断 跳过链路完整\n'
    '  （JudgeSystem → engine.skipXxxPhasePlayers Set → TurnManager.executeXxxPhase）\n'
    '- 测试：87/1819 + 1 skipped + E2E 2/2')

result = subprocess.run(['git', 'commit', '-m', commit_msg], capture_output=True, text=True)
print('STDOUT:', result.stdout)
print('STDERR:', result.stderr)
print('RC:', result.returncode)

result = subprocess.run(['git', 'log', '--oneline', '-3'], capture_output=True, text=True)
print(result.stdout)
