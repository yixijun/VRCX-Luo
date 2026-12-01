using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using CefSharp;

namespace VRCX;

internal sealed class DesktopFriendsSidebarPopupHandler(MainForm owner) : CefSharp.Handler.LifeSpanHandler
{
    private const string SidebarName = "vrcx-desktop-friends-sidebar";
    private const uint RootWindow = 2;
    private readonly Dictionary<int, MainForm.SidebarForm> sidebars = new();

    [DllImport("user32.dll")]
    private static extern IntPtr GetAncestor(IntPtr window, uint flags);

    protected override bool OnBeforePopup(
        IWebBrowser webBrowser, IBrowser browser, IFrame frame, string targetUrl, string targetFrameName,
        WindowOpenDisposition disposition, bool userGesture, IPopupFeatures features, IWindowInfo windowInfo,
        IBrowserSettings settings, ref bool noJavascriptAccess, out IWebBrowser newBrowser)
    {
        newBrowser = null;
        if (!browser.IsPopup && frame.IsMain && targetFrameName == SidebarName &&
            (string.IsNullOrEmpty(targetUrl) || targetUrl == "about:blank"))
        {
            var (handle, bounds) = owner.Invoke(owner.HostDesktopFriendsSidebar);
            windowInfo.SetAsChild(handle, new CefSharp.Structs.Rect(0, 0, bounds.Width, bounds.Height));
        }
        return false;
    }

    protected override void OnAfterCreated(IWebBrowser webBrowser, IBrowser browser)
    {
        if (!browser.IsPopup) return;
        using var host = browser.GetHost();
        var handle = host.GetWindowHandle();
        var root = GetAncestor(handle, RootWindow);
        if (Control.FromHandle(root) is MainForm.SidebarForm popup)
        {
            sidebars.Add(browser.Identifier, popup);
            popup.AttachBrowser(browser, handle);
        }
    }

    protected override bool DoClose(IWebBrowser webBrowser, IBrowser browser)
    {
        if (sidebars.TryGetValue(browser.Identifier, out var popup))
            popup.AllowBrowserClose();
        // CEF sends WM_CLOSE to the popup after its unload handlers finish.
        return false;
    }

    protected override void OnBeforeClose(IWebBrowser webBrowser, IBrowser browser)
    {
        if (sidebars.Remove(browser.Identifier, out var popup))
            popup.DetachBrowser();
    }
}
