using System.Text.Json;
using CefSharp;

namespace VRCX;

public partial class MainForm
{
    private DesktopFriendsSidebar desktopFriendsSidebar;
    private const string DesktopFriendsSidebarWidthKey = "VRCX_desktopFriendsSidebarWidth";

    internal bool ConfigureDesktopFriendsSidebar(bool enabled, bool autoHide, string side)
    {
        if (desktopFriendsSidebar is null)
        {
            if (!enabled) return true;
            int.TryParse(VRCXStorage.Instance.Get(DesktopFriendsSidebarWidthKey), out var width);
            desktopFriendsSidebar = new DesktopFriendsSidebar(this, width, RememberDesktopFriendsSidebarWidth, NotifyDesktopFriendsSidebarDock);
            HandleDestroyed += (_, _) =>
            {
                desktopFriendsSidebar?.Dispose();
                desktopFriendsSidebar = null;
            };
        }

        desktopFriendsSidebar.Configure(enabled, autoHide, side);
        return true;
    }

    private static void RememberDesktopFriendsSidebarWidth(int width)
    {
        VRCXStorage.Instance.Set(DesktopFriendsSidebarWidthKey, width.ToString());
        VRCXStorage.Instance.Save();
    }

    private void NotifyDesktopFriendsSidebarDock(string side)
    {
        if (Browser?.CanExecuteJavascriptInMainFrame != true || Browser.IsLoading) return;
        Browser.ExecuteScriptAsync(
            $"window.dispatchEvent(new CustomEvent('vrcx-desktop-friends-sidebar-docked', {{ detail: {JsonSerializer.Serialize(side)} }}));");
    }
}
