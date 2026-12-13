' IELTS Reading - stop the practice server.
'
' Runs "node serve.mjs --stop", which asks the server over HTTP to shut down and
' waits until the port is free. No process id is guessed and no other program is
' ever killed: if port 5173 belongs to something else, this reports it and does
' nothing.
'
' Your progress stays in the browser (localStorage for http://127.0.0.1:5173),
' so stopping the server loses nothing.

Option Explicit

Const PORT = 5173

Dim fso, shell, root, serveJs, logPath, nodeExe, code

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

root = fso.GetParentFolderName(WScript.ScriptFullName)
serveJs = fso.BuildPath(root, "serve.mjs")
logPath = fso.BuildPath(root, ".serve.log")

If Not fso.FileExists(serveJs) Then
  MsgBox "serve.mjs was not found next to this script." & vbCrLf & vbCrLf & _
         "Expected: " & serveJs, vbCritical, "IELTS Reading"
  WScript.Quit 1
End If

nodeExe = ResolveNode()
shell.Environment("Process")("IELTS_SERVE_LOG") = logPath

' Window style 0 hides the console; True waits for the exit code.
On Error Resume Next
code = shell.Run(Quote(nodeExe) & " " & Quote(serveJs) & " --port " & PORT & " --stop", 0, True)
If Err.Number <> 0 Then
  Err.Clear
  On Error GoTo 0
  MsgBox "Could not run Node.js to stop the server." & vbCrLf & vbCrLf & _
         "Tried: " & nodeExe, vbCritical, "IELTS Reading"
  WScript.Quit 1
End If
On Error GoTo 0

Select Case code
  Case 0
    MsgBox "The practice server has been stopped." & vbCrLf & vbCrLf & _
           "Your progress is saved in the browser and will still be there " & _
           "the next time you start the practice test.", _
           vbInformation, "IELTS Reading"
  Case 2
    MsgBox "The practice server is not running." & vbCrLf & vbCrLf & _
           "Nothing is listening on port " & PORT & ", so there is nothing to stop.", _
           vbInformation, "IELTS Reading"
  Case 3
    MsgBox "Port " & PORT & " is used by another program, not by this practice app." & vbCrLf & vbCrLf & _
           "Nothing was stopped. Close that other program yourself if you need the port.", _
           vbExclamation, "IELTS Reading"
  Case Else
    MsgBox "The practice server did not stop within a few seconds." & vbCrLf & vbCrLf & _
           "See the log: " & logPath, vbExclamation, "IELTS Reading"
End Select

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
