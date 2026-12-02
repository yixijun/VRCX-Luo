using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows.Forms;
using CefSharp;

namespace VRCX;

public partial class MainForm
{
    private const string DesktopFriendsSidebarWidthKey = "VRCX_desktopFriendsSidebarWidth";
    private DesktopFriendsSidebar sidebarDock;
    private Form sidebarWindow;
    private bool sidebarAutoHide;
    private string sidebarSide = "right";
    private string sidebarTitle = "VRCX-Luo";
    private bool sidebarKeepOpen;
    private bool sidebarAnimate = true;

    internal void SetDesktopFriendsSidebarPresentation(bool keepOpen, bool animate)
    {
        sidebarKeepOpen = keepOpen;
        sidebarAnimate = animate;
        sidebarDock?.SetPresentation(keepOpen, animate);
    }

    internal void BeginDesktopFriendsSidebarDrag(string edge) => sidebarDock?.BeginPointerDrag(edge);

    internal bool ConfigureDesktopFriendsSidebar(bool enabled, bool autoHide, string side, string title)
    {
        sidebarAutoHide = autoHide;
        if (side is "left" or "right") sidebarSide = side;
        if (!string.IsNullOrWhiteSpace(title)) sidebarTitle = title;

        if (enabled)
            sidebarDock?.Configure(autoHide, side);

        return true;
    }

    internal (IntPtr Handle, Rectangle Bounds) HostDesktopFriendsSidebar()
    {
        var area = Screen.FromHandle(Handle).WorkingArea;
        var popup = new SidebarForm
        {
            Text = sidebarTitle,
            Icon = Icon,
            ShowInTaskbar = false,
            FormBorderStyle = FormBorderStyle.None,
            StartPosition = FormStartPosition.Manual,
            Location = area.Location,
            MinimumSize = new Size(270, 200),
            TopMost = true,
            MaximizeBox = false,
            MinimizeBox = false,
            BackColor = Color.FromArgb(24, 24, 27)
        };
        sidebarWindow = popup;
        var panel = popup.BrowserPanel;
        int.TryParse(VRCXStorage.Instance.Get(DesktopFriendsSidebarWidthKey), out var width);
        var dock = new DesktopFriendsSidebar(popup, width, area, RememberDesktopFriendsSidebarWidth, NotifyDesktopFriendsSidebarDock);
        sidebarDock = dock;
        dock.SetPresentation(sidebarKeepOpen, sidebarAnimate);
        dock.Configure(sidebarAutoHide, sidebarSide);

        FormClosed += CloseSidebarWithMainWindow;
        popup.FormClosed += (_, _) =>
        {
            FormClosed -= CloseSidebarWithMainWindow;
            dock.Dispose();
            if (sidebarWindow == popup)
            {
                sidebarDock = null;
                sidebarWindow = null;
                sidebarKeepOpen = false;
            }
        };
        popup.Show();
        return (panel.Handle, panel.ClientRectangle);
    }

    private void CloseSidebarWithMainWindow(object sender, FormClosedEventArgs args) => sidebarWindow?.Close();

    private static void RememberDesktopFriendsSidebarWidth(int width)
    {
        VRCXStorage.Instance.Set(DesktopFriendsSidebarWidthKey, width.ToString());
        VRCXStorage.Instance.Save();
    }

    private void NotifyDesktopFriendsSidebarDock(string side)
    {
        sidebarSide = side;
        if (Browser?.CanExecuteJavascriptInMainFrame != true || Browser.IsLoading) return;
        Browser.ExecuteScriptAsync(
            $"window.dispatchEvent(new CustomEvent('vrcx-desktop-friends-sidebar-docked', {{ detail: {JsonSerializer.Serialize(side)} }}));");
    }

    internal sealed class SidebarForm : Form
    {
        private const uint ResizeWithoutActivation = 0x4014;
        private volatile IBrowser browser;
        private IntPtr browserHandle;
        private volatile bool browserMayClose;

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);

        internal Panel BrowserPanel { get; } = new() { Dock = DockStyle.Fill };

        protected override bool ShowWithoutActivation => true;

        internal SidebarForm()
        {
            Controls.Add(BrowserPanel);
            BrowserPanel.Resize += (_, _) =>
            {
                if (!browserMayClose && browserHandle != IntPtr.Zero)
                {
                    var size = BrowserPanel.ClientSize;
                    SetWindowPos(browserHandle, IntPtr.Zero, 0, 0, size.Width, size.Height, ResizeWithoutActivation);
                }
            };
        }

        internal void AttachBrowser(IBrowser value, IntPtr handle)
        {
            browserHandle = handle;
            browser = value;
        }

        internal void AllowBrowserClose() => browserMayClose = true;
        internal void DetachBrowser()
        {
            browserHandle = IntPtr.Zero;
            browser = null;
        }

        protected override void OnFormClosing(FormClosingEventArgs args)
        {
            base.OnFormClosing(args);
            var currentBrowser = browser;
            if (!browserMayClose && currentBrowser?.IsDisposed == false && args.CloseReason == CloseReason.UserClosing)
            {
                args.Cancel = true;
                _ = Cef.UIThreadTaskFactory.StartNew(() =>
                {
                    if (currentBrowser.IsDisposed) return;
                    using var host = currentBrowser.GetHost();
                    host?.CloseBrowser(false);
                });
            }
        }
    }
}
