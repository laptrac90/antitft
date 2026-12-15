using System;
using System.Diagnostics;
using System.IO;

internal static class HavenLauncher
{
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
                    Console.Error.WriteLine("Haven stopped with exit code " + process.ExitCode + ".");
                return process.ExitCode;
            }
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
