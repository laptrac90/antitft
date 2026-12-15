using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

internal static class HavenLauncher
{
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint GetConsoleProcessList(uint[] processList, uint processCount);

    private static int Fail(string message, int exitCode)
    {
        Console.Error.WriteLine(message);
        // Explorer creates a console for this process. Keep it open on failure so
        // the user can read the error; inherited or redirected consoles must not hang.
        try
        {
            if (!Console.IsInputRedirected && GetConsoleProcessList(new uint[2], 2) == 1)
            {
                Console.Error.WriteLine("Press any key to close this window.");
                Console.ReadKey(true);
            }
        }
        catch (IOException) { }
        return exitCode;
    }

    private static int Main()
    {
        try
        {
            string script = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "HavenAgent.ps1");
            if (!File.Exists(script))
                throw new FileNotFoundException("Extract the whole Haven Windows ZIP and keep HavenAgent.ps1 next to HavenAgent.exe.");

            string windowsPowerShell = Path.Combine(Environment.SystemDirectory,
                @"WindowsPowerShell\v1.0\powershell.exe");
            // Use the visible interactive console and the user's existing script execution policy.
            var start = new ProcessStartInfo(windowsPowerShell, "-NoLogo -NoProfile -File \"" + script + "\"")
            {
                UseShellExecute = false
            };
            using (Process process = Process.Start(start))
            {
                process.WaitForExit();
                if (process.ExitCode != 0)
                    return Fail("Haven stopped with exit code " + process.ExitCode + ".\n" +
                        "If PowerShell says scripts are disabled, open PowerShell in this folder and run:\n" +
                        "  Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned\n" +
                        "  .\\HavenAgent.exe\n" +
                        "If the downloaded script is blocked, verify its source before unblocking it. " +
                        "Your organization's policy may still prevent it from running.", process.ExitCode);
                return process.ExitCode;
            }
        }
        catch (Exception error)
        {
            return Fail(error.Message, 1);
        }
    }
}
