using System;
using Valve.VR;

namespace VRCX;

internal static class OverlaySession
{
    // Run on the render thread while its textures and OpenVR interfaces are valid.
    internal static void Shutdown(CVROverlay overlay, DashboardOverlay dashboard,
        ref ulong wrist, ref ulong hmd, Action shutdown)
    {
        try
        {
            dashboard.Release(overlay);
            Release(overlay, wrist);
            Release(overlay, hmd);
        }
        finally
        {
            wrist = hmd = 0;
            shutdown();
        }
    }

    private static void Release(CVROverlay overlay, ulong handle)
    {
        if (overlay == null || handle == 0) return;
        overlay.ClearOverlayTexture(handle);
        overlay.HideOverlay(handle);
        overlay.DestroyOverlay(handle);
    }
}
