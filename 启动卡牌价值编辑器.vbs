' 卡牌价值编辑器 - 无窗口启动器
' 双击运行，后台启动服务器并自动打开浏览器，无控制台窗口
Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
' 定位项目根目录（本 vbs 所在目录）
projectRoot = fso.GetParentFolderName(WScript.ScriptFullName)
serverPath = projectRoot & "\tools\card_values_editor\server.js"
' 后台启动 node 服务器（0 = 隐藏窗口，False = 不等待）
WshShell.Run "cmd /c node """ & serverPath & """", 0, False
' 等待服务器启动
WScript.Sleep 1200
' 打开浏览器
WshShell.Run "http://localhost:3210/"
