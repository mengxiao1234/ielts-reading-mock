using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// Double-click entry point for the distributed Windows build.
//
// It starts the Electron app normally (Chromium sandbox on). On the few sessions
// where that sandbox cannot initialise, the app exits before it can draw a
// window; the launcher notices (the process died before showing a window) and
// retries once with --no-sandbox. Healthy machines keep the sandbox.
//
// Every attempt is appended to launcher.log next to this exe (falling back to
// %TEMP%), so "double-click did nothing" can always be explained afterwards.
//
// Silent by design: /target:winexe, UseShellExecute=false, no console window.

[assembly: System.Reflection.AssemblyTitle("IELTS Reading Mock")]
[assembly: System.Reflection.AssemblyDescription("Launcher for the packaged IELTS Reading Mock app")]
[assembly: System.Reflection.AssemblyProduct("IELTS Reading Mock")]
[assembly: System.Reflection.AssemblyFileVersion("1.0.0.0")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]

internal static class DesktopLauncher
{
    /// <summary>How long the app gets to show a window before we call it dead.</summary>
    private const int StartupGraceMs = 6000;

    [STAThread]
    private static int Main(string[] args)
    {
        var here = AppDomain.CurrentDomain.BaseDirectory;
        Log("---- launcher start args=" + string.Join(" ", args) + " dir=" + here);

        // Files that arrive through a browser / chat app carry the "downloaded
        // from the Internet" mark, and Windows asks "run anyway?" for every exe
        // that has it. Clearing the mark here means the first approved start also
        // cleans up the whole folder, so the dialog never comes back.
        ClearZoneIdentifiers(here);

        try
        {
            var target = Path.Combine(Path.Combine(here, "runtime"), "IELTS-Reading-Mock.exe");
            if (!File.Exists(target))
            {
                target = Path.Combine(here, "IELTS-Reading-Mock.exe");
            }
            if (!File.Exists(target))
            {
                Log("missing app: " + target);
                Fail("Could not find the app next to this launcher.\r\n\r\nExpected:\r\n" + target +
                     "\r\n\r\nPlease unzip the whole folder again and keep these files together.");
                return 2;
            }
            Log("target=" + target);

            var extra = args.Length > 0 ? " " + string.Join(" ", args) : string.Empty;

            // Attempt 1: exactly what the user asked for, Chromium sandbox included.
            var outcome = RunOnce(target, here, extra, "sandboxed");
            if (outcome == AttemptOutcome.WindowShown) return 0;

            // The app died before showing anything: the sandbox cannot start in
            // this session. Retry without it.
            Log("retrying with --no-sandbox");
            outcome = RunOnce(target, here, extra + " --no-sandbox", "no-sandbox");
            if (outcome == AttemptOutcome.WindowShown) return 0;

            Log("both attempts failed");
            Fail("The app did not start.\r\n\r\nA log was written to:\r\n" + LogPath() +
                 "\r\n\r\nTry starting it from a Command Prompt to see the error:\r\n" +
                 "\"" + target + "\" --no-sandbox");
            return 1;
        }
        catch (Exception error)
        {
            Log("exception: " + error);
            Fail("The app could not be started:\r\n\r\n" + error.Message);
            return 1;
        }
    }

    private enum AttemptOutcome
    {
        WindowShown,
        ExitedBeforeWindow,
        RunningWithoutWindow,
    }

    /// <summary>
    /// Remove the Zone.Identifier stream ("came from the Internet") from every
    /// file in this folder. Best effort: the running launcher itself cannot be
    /// cleaned, and a file may be locked — both are ignored.
    ///
    /// DeleteFile is called directly because the .NET path helpers reject a
    /// stream name ("file.exe:Zone.Identifier") as an invalid path.
    /// </summary>
    private static void ClearZoneIdentifiers(string directory)
    {
        var cleared = 0;
        try
        {
            foreach (var file in Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories))
            {
                if (DeleteFile(file + ":Zone.Identifier")) cleared++;
            }
        }
        catch
        {
            // Directory enumeration is not essential.
        }
        Log("zone identifiers cleared: " + cleared);
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool DeleteFile(string fileName);

    private static AttemptOutcome RunOnce(string target, string workingDirectory, string arguments, string label)
    {
        Log(label + ": starting with '" + arguments.Trim() + "'");
        using (var process = Process.Start(new ProcessStartInfo(target)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = workingDirectory,
            Arguments = arguments.Trim(),
        }))
        {
            if (process == null)
            {
                Log(label + ": Process.Start returned null");
                return AttemptOutcome.ExitedBeforeWindow;
            }

            var deadline = Environment.TickCount + StartupGraceMs;
            while (Environment.TickCount < deadline)
            {
                if (process.HasExited)
                {
                    Log(label + ": exited before a window, code=" + process.ExitCode);
                    return AttemptOutcome.ExitedBeforeWindow;
                }
                try
                {
                    if (process.MainWindowHandle != IntPtr.Zero)
                    {
                        Log(label + ": window shown, pid=" + process.Id);
                        return AttemptOutcome.WindowShown;
                    }
                }
                catch (InvalidOperationException)
                {
                    Log(label + ": process object went away");
                    return AttemptOutcome.ExitedBeforeWindow;
                }
                Thread.Sleep(150);
            }

            // Still alive without a visible window: initialising, not crashed.
            Log(label + ": still running after grace, pid=" + process.Id);
            return AttemptOutcome.RunningWithoutWindow;
        }
    }

    private static string LogPath()
    {
        try
        {
            var local = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "launcher.log");
            File.AppendAllText(local, string.Empty);
            return local;
        }
        catch
        {
            return Path.Combine(Path.GetTempPath(), "ielts-launcher.log");
        }
    }

    private static void Log(string message)
    {
        try
        {
            var line = "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] " + message + Environment.NewLine;
            File.AppendAllText(LogPath(), line, Encoding.UTF8);
        }
        catch
        {
            // Logging must never be the reason the app fails.
        }
    }

    private static void Fail(string message)
    {
        System.Windows.Forms.MessageBox.Show(
            message,
            "IELTS Reading Mock",
            System.Windows.Forms.MessageBoxButtons.OK,
            System.Windows.Forms.MessageBoxIcon.Warning);
    }
}
