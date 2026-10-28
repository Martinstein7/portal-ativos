' --- Portal de Ativos: abre o portal sem precisar do VS Code -----------------------
' Dois cliques neste arquivo (ou no atalho da Area de Trabalho):
'   - se o portal ja estiver no ar, so abre o navegador;
'   - se nao, liga o servidor em segundo plano, sem janela, e abre o navegador
'     quando ele responder.
' O que o servidor escreve vai para portal.log, nesta pasta.
' Para desligar: Gerenciador de Tarefas > Node.js JavaScript Runtime > Finalizar.
Option Explicit

Const URL = "http://localhost:5173/"
Dim shell, fso, pasta, node, i
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)

Function PortalNoAr()
  Dim http
  PortalNoAr = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1000, 1000, 1000, 1000
  http.open "GET", URL, False
  http.send
  If Err.Number = 0 Then PortalNoAr = (http.status = 200)
  On Error GoTo 0
End Function

If Not PortalNoAr() Then
  node = "C:\Program Files\nodejs\node.exe"
  If Not fso.FileExists(node) Then node = "node"
  shell.CurrentDirectory = pasta
  ' 0 = sem janela; False = nao espera o servidor terminar
  shell.Run "cmd /c """"" & node & """ node_modules\vite\bin\vite.js --host > portal.log 2>&1""", 0, False
  For i = 1 To 30
    WScript.Sleep 1000
    If PortalNoAr() Then Exit For
  Next
End If

shell.Run URL
