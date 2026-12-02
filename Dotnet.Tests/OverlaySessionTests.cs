using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Valve.VR;
using VRCX;
using Xunit;

namespace VRCX.Tests;

public class OverlaySessionTests
{
    [Fact]
    public void ReleasesTexturesAndOverlaysBeforeDisconnectingOpenVr()
    {
        var calls = new List<string>();
        var table = new IVROverlay
        {
            CreateDashboardOverlay = (IntPtr key, IntPtr name, ref ulong main, ref ulong thumbnail) => { main = 30; thumbnail = 31; return EVROverlayError.None; },
            SetOverlayFromFile = (ulong h, IntPtr path) => EVROverlayError.None,
            SetOverlayWidthInMeters = (ulong h, float width) => EVROverlayError.None,
            SetOverlayInputMethod = (ulong h, VROverlayInputMethod method) => EVROverlayError.None,
            SetOverlayFlag = (ulong h, VROverlayFlags flag, bool enabled) => EVROverlayError.None,
            SetOverlayMouseScale = (ulong h, ref HmdVector2_t scale) => EVROverlayError.None,
            IsDashboardVisible = () => false,
            PollNextOverlayEvent = (ulong h, ref VREvent_t e, uint size) => false,
            ClearOverlayTexture = h => { calls.Add($"clear:{h}"); return EVROverlayError.None; },
            HideOverlay = h => { calls.Add($"hide:{h}"); return EVROverlayError.None; },
            DestroyOverlay = h => { calls.Add($"destroy:{h}"); return EVROverlayError.None; }
        };
        var memory = Marshal.AllocHGlobal(Marshal.SizeOf<IVROverlay>());
        try
        {
            Marshal.StructureToPtr(table, memory, false);
            ulong wrist = 10, hmd = 20;
            var overlay = new CVROverlay(memory);
            var dashboard = new DashboardOverlay();
            dashboard.Update(overlay, ".", _ => {}, (_, _) => {});
            OverlaySession.Shutdown(overlay, dashboard,
                ref wrist, ref hmd, () => calls.Add("shutdown"));
            Assert.Equal(new[] { "clear:30", "hide:30", "destroy:30", "destroy:31", "clear:10", "hide:10", "destroy:10", "clear:20", "hide:20", "destroy:20", "shutdown" }, calls);
            Assert.Equal(0UL, wrist);
            Assert.Equal(0UL, hmd);
        }
        finally { Marshal.FreeHGlobal(memory); GC.KeepAlive(table); }
    }

    [Fact]
    public void HandlesAnActiveSessionWithoutAnyVisibleOverlays()
    {
        ulong wrist = 0, hmd = 0;
        var stopped = false;
        OverlaySession.Shutdown(null, new DashboardOverlay(), ref wrist, ref hmd, () => stopped = true);
        Assert.True(stopped);
    }
}
