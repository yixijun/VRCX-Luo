using System;

namespace VRCX;

internal static class GameLogLaunchMode
{
    internal static string Detect(ReadOnlySpan<char> message)
    {
        if (message.StartsWith("VR Disabled", StringComparison.Ordinal) ||
            message.Equals("Arg: --no-vr", StringComparison.Ordinal))
            return "desktop";

        if (message.StartsWith("<b>[SteamVR]</b> Initialized.", StringComparison.Ordinal) ||
            message.StartsWith("STEAMVR HMD Model: ", StringComparison.Ordinal) ||
            message.Equals("OpenVR initialized!", StringComparison.Ordinal))
            return "vr";

        return "";
    }
}
