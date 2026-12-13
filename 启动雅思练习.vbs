' IELTS Reading - double-click launcher (no console window).
'
' What it does:
'   1. asks the practice server on 127.0.0.1:5173 whether it is already up;
'   2. if it is not, starts "node serve.mjs" with a hidden window (window style
'      0, so no black console flashes) and waits for it to answer;
'   3. opens the default browser at http://127.0.0.1:5173/.
'
' Double-clicking twice does NOT start a second server: the probe answers first,
' and serve.mjs itself also refuses to bind a port that this app already owns.
'
' The first start after a code change reuses dist/; if dist/ is missing,
' serve.mjs builds it once with the project's own Vite (that is why the wait is
' generous). Anything that goes wrong is written to .serve.log next to this
' script - the window is hidden, so that file is the only trace.

Option Explicit

Const PORT = 5173
Const URL = "http://127.0.0.1:5173/"
Const HEALTH = "http://127.0.0.1:5173/__health"
Const APP_ID = "ielts-reading-mock"
' 100 x 250 ms = 25 s: enough for the one-off build on the very first run.
Const WAIT_TICKS = 100

Dim fso, shell, root, serveJs, logPath, nodeExe, msg, state, tick

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

root = fso.GetParentFolderName(WScript.ScriptFullName)
serveJs = fso.BuildPath(root, "serve.mjs")
logPath = fso.BuildPath(root, ".serve.log")

If Not fso.FileExists(serveJs) Then
  MsgBox "serve.mjs was not found next to this launcher." & vbCrLf & vbCrLf & _
         "Expected: " & serveJs, vbCritical, "IELTS Reading"
  WScript.Quit 1
End If

' Already running? Reuse it.
If Probe() = 1 Then
  OpenBrowser
  WScript.Quit 0
End If

nodeExe = ResolveNode()
shell.Environment("Process")("IELTS_SERVE_LOG") = logPath

' Window style 0 = hidden: this is what keeps the console from appearing.
On Error Resume Next
shell.Run Quote(nodeExe) & " " & Quote(serveJs) & " --port " & PORT, 0, False
If Err.Number <> 0 Then
  Err.Clear
  On Error GoTo 0
  msg = "Could not start Node.js." & vbCrLf & vbCrLf & _
        "Node.js has to be installed (https://nodejs.org) and on PATH." & vbCrLf & _
        "Tried: " & nodeExe
  MsgBox msg, vbCritical, "IELTS Reading"
  WScript.Quit 1
End If
On Error GoTo 0

' Wait for the server to answer its health check.
state = 0
For tick = 1 To WAIT_TICKS
  WScript.Sleep 250
  state = Probe()
  If state = 1 Then Exit For
Next

If state = 1 Then
  OpenBrowser
  WScript.Quit 0
End If

If state = 2 Then
  msg = "Port " & PORT & " is already used by another program" & vbCrLf & _
        "(for example a 'pnpm dev' window)." & vbCrLf & vbCrLf & _
        "Close that program, then double-click this launcher again."
Else
  msg = "The practice server did not answer within 25 seconds." & vbCrLf & vbCrLf & _
        "Log: " & logPath & vbCrLf & vbCrLf & _
        "If the log says the build failed, run 'pnpm install' and 'pnpm build'" & vbCrLf & _
        "once in the project folder, then try again."
End If
MsgBox msg, vbExclamation, "IELTS Reading"
WScript.Quit 1

' --------------------------------------------------------------------
' Returns 1 when this app answers, 2 when something else answers, 0 when
' nothing is listening. Never raises: it runs under "On Error Resume Next".
' --------------------------------------------------------------------
Function Probe()
  Dim xhr, made

  Probe = 0
  On Error Resume Next

  made = False
  Set xhr = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  If Err.Number = 0 Then made = True
  If Not made Then
    Err.Clear
    Set xhr = CreateObject("MSXML2.XMLHTTP.6.0")
    If Err.Number = 0 Then made = True
  End If
  If Not made Then
    Err.Clear
    Set xhr = CreateObject("MSXML2.XMLHTTP")
    If Err.Number = 0 Then made = True
  End If
  If Not made Then
    Err.Clear
    Exit Function
  End If

  ' Loopback must never go through a system proxy, and a dead port must not
  ' block the launcher for the default two-minute timeout.
  xhr.setProxy 1
  Err.Clear
  xhr.setTimeouts 500, 500, 1500, 1500
  Err.Clear
  xhr.Open "GET", HEALTH, False
  xhr.Send
  If Err.Number <> 0 Then
    Err.Clear
    Exit Function
  End If

  If xhr.status = 200 And InStr(1, xhr.responseText, APP_ID, vbTextCompare) > 0 Then
    Probe = 1
  Else
    Probe = 2
  End If
  Err.Clear
End Function

' The default browser, with no console and no intermediary window.
Sub OpenBrowser()
  Dim app

  On Error Resume Next
  Set app = CreateObject("Shell.Application")
  app.ShellExecute URL
  If Err.Number <> 0 Then
    Err.Clear
    shell.Run "explorer.exe " & Quote(URL), 1, False
  End If
  Err.Clear
End Sub

' node.exe from the usual install locations, otherwise the one on PATH.
Function ResolveNode()
  Dim candidates, i, candidate

  candidates = Array( _
    shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe"), _
    shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%\nodejs\node.exe"), _
    shell.ExpandEnvironmentStrings("%NVM_SYMLINK%\node.exe"), _
    shell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe"), _
    shell.ExpandEnvironmentStrings("%USERPROFILE%\scoop\apps\nodejs\current\node.exe"))

  For i = 0 To UBound(candidates)
    candidate = candidates(i)
    ' An unset variable stays literal ("%NVM_SYMLINK%\node.exe"); skip those.
    If InStr(candidate, "%") = 0 Then
      If fso.FileExists(candidate) Then
        ResolveNode = candidate
        Exit Function
      End If
    End If
  Next

  ResolveNode = "node.exe"
End Function

Function Quote(value)
  Quote = """" & value & """"
End Function
