using VRCX;
using Xunit;

namespace VRCX.Tests;

public class GameLogLaunchModeTests
{
    [Theory]
    [InlineData("<b>[SteamVR]</b> Initialized. Connected to a headset", "vr")]
    [InlineData("STEAMVR HMD Model: Oculus Quest2", "vr")]
    [InlineData("OpenVR initialized!", "vr")]
    [InlineData("VR Disabled", "desktop")]
    [InlineData("Arg: --no-vr", "desktop")]
    [InlineData("Initializing VRSDK.", "")]
    [InlineData("<b>[SteamVR]</b> Not Initialized (109)", "")]
    [InlineData("Loaded Input Binding[_OPENXR_GENERIC]: Custom", "")]
    public void DetectsExplicitGameMode(string message, string expected)
    {
        Assert.Equal(expected, GameLogLaunchMode.Detect(message));
    }
}
