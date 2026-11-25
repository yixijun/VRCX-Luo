using System;
using System.Drawing;
using System.Windows.Forms;

namespace VRCX;

internal sealed class DesktopFriendsSidebar : IDisposable
{
    private enum Edge { None, Left, Right }

    private readonly Form window;
    private readonly Action<int> rememberWidth;
    private readonly Action<string> dockChanged;
    private readonly Timer timer = new() { Interval = 100 };
    private int preferredWidth;
    private Rectangle mainBounds;
    private Rectangle mainWorkArea;
    private FormWindowState mainState;
    private bool mainTopMost;
    private bool mainMaximizeBox;
    private Region mainRegion;
    private Edge dock;
    private Rectangle workArea;
    private bool autoHide;
    private bool moving;
    private bool collapsed;
    private long holdUntil;
    private long? outsideSince;

    internal bool IsActive { get; private set; }

    internal DesktopFriendsSidebar(Form window, int preferredWidth, Action<int> rememberWidth, Action<string> dockChanged)
    {
        this.window = window;
        this.preferredWidth = preferredWidth > 0 ? preferredWidth : 420;
        this.rememberWidth = rememberWidth;
        this.dockChanged = dockChanged;
        timer.Tick += (_, _) => UpdatePointer(Cursor.Position, Environment.TickCount64);
        window.ResizeBegin += BeginMove;
        window.ResizeEnd += EndMove;
        window.Activated += WindowActivated;
        window.VisibleChanged += WindowVisibilityChanged;
    }

    internal void Configure(bool enabled, bool hideAtEdge, string side = "")
    {
        if (!enabled)
        {
            if (IsActive) Restore();
            return;
        }

        autoHide = hideAtEdge;
        if (IsActive)
        {
            Reveal();
            if (side is "left" or "right")
            {
                workArea = Screen.FromHandle(window.Handle).WorkingArea;
                dock = side == "left" ? Edge.Left : Edge.Right;
                SnapToEdge();
            }
            timer.Enabled = autoHide;
            return;
        }

        workArea = Screen.FromHandle(window.Handle).WorkingArea;
        mainState = window.WindowState == FormWindowState.Maximized ? FormWindowState.Maximized : FormWindowState.Normal;
        mainBounds = window.WindowState == FormWindowState.Normal ? window.Bounds : window.RestoreBounds;
        mainWorkArea = Screen.FromRectangle(mainBounds).WorkingArea;
        mainTopMost = window.TopMost;
        mainMaximizeBox = window.MaximizeBox;
        mainRegion = window.Region?.Clone();
        IsActive = true;
        window.WindowState = FormWindowState.Normal;
        window.MaximizeBox = false;
        window.TopMost = true;
        dock = side == "left" ? Edge.Left : Edge.Right;
        var width = (int)Math.Min(Math.Max(window.MinimumSize.Width, preferredWidth * (long)window.DeviceDpi / 96), workArea.Width);
        window.Bounds = new Rectangle(dock == Edge.Left ? workArea.Left : workArea.Right - width, workArea.Top, width, workArea.Height);
        Reveal();
        timer.Enabled = autoHide;
    }

    internal void Reveal()
    {
        Expand();
        outsideSince = null;
        holdUntil = Environment.TickCount64 + 1000;
    }

    internal void UpdatePointer(Point pointer, long now)
    {
        if (!IsActive || !autoHide || !window.Visible || window.WindowState != FormWindowState.Normal || moving)
            return;

        var area = Screen.FromHandle(window.Handle).WorkingArea;
        if (workArea != area)
        {
            workArea = area;
            Reveal();
            if (dock != Edge.None) SnapToEdge();
        }

        var bounds = window.Bounds;
        var edge = DetectEdge(bounds);
        if (edge != dock)
        {
            UpdateDock(edge);
            Reveal();
            if (dock != Edge.None) SnapToEdge();
            return;
        }
        if (dock == Edge.None) return;
        if (collapsed)
        {
            if (EdgeStrip(bounds).Contains(pointer))
            {
                Expand();
                holdUntil = now + 600;
            }
            return;
        }
        if (bounds.Contains(pointer) || now < holdUntil)
        {
            outsideSince = null;
            return;
        }
        outsideSince ??= now;
        if (now - outsideSince.Value < 500) return;
        // Clip the window in place so it never overlaps the next monitor.
        var strip = EdgeStrip(bounds);
        strip.Offset(-bounds.Left, -bounds.Top);
        SetRegion(new Region(strip));
        collapsed = true;
        outsideSince = null;
    }

    private Rectangle EdgeStrip(Rectangle bounds)
    {
        var width = Math.Min(bounds.Width, Scale(13));
        var x = dock == Edge.Left ? bounds.Left : bounds.Right - width;
        return new Rectangle(x, bounds.Top, width, bounds.Height);
    }

    private void BeginMove(object sender, EventArgs args)
    {
        if (!IsActive) return;
        moving = true;
        Reveal();
    }

    private void EndMove(object sender, EventArgs args)
    {
        if (!IsActive) return;
        moving = false;
        workArea = Screen.FromHandle(window.Handle).WorkingArea;
        UpdateDock(DetectEdge(window.Bounds));
        if (dock != Edge.None) SnapToEdge();
        var width = (int)Math.Round(window.Width * 96d / window.DeviceDpi);
        if (width != preferredWidth)
        {
            preferredWidth = width;
            rememberWidth(width);
        }
        Reveal();
    }

    private void UpdateDock(Edge edge)
    {
        if (edge == dock) return;
        dock = edge;
        if (edge != Edge.None) dockChanged(edge == Edge.Left ? "left" : "right");
    }

    private Edge DetectEdge(Rectangle bounds)
    {
        var left = Math.Abs(bounds.Left - workArea.Left);
        var right = Math.Abs(bounds.Right - workArea.Right);
        return Math.Min(left, right) > Scale(28) ? Edge.None : left <= right ? Edge.Left : Edge.Right;
    }

    private void SnapToEdge()
    {
        var width = Math.Min(window.Width, workArea.Width);
        var height = Math.Min(window.Height, workArea.Height);
        window.Bounds = new Rectangle(
            dock == Edge.Left ? workArea.Left : workArea.Right - width,
            Math.Clamp(window.Top, workArea.Top, workArea.Bottom - height), width, height);
    }

    private void Restore()
    {
        timer.Stop();
        Expand();
        var area = Screen.FromRectangle(mainBounds).WorkingArea;
        var width = Math.Min(mainBounds.Width, area.Width);
        var height = Math.Min(mainBounds.Height, area.Height);
        window.WindowState = FormWindowState.Normal;
        window.MaximizeBox = mainMaximizeBox;
        window.Bounds = area == mainWorkArea ? mainBounds : new Rectangle(
            Math.Clamp(mainBounds.Left, area.Left, area.Right - width),
            Math.Clamp(mainBounds.Top, area.Top, area.Bottom - height), width, height);
        window.TopMost = mainTopMost;
        window.WindowState = mainState;
        mainRegion?.Dispose();
        mainRegion = null;
        IsActive = false;
        moving = false;
    }

    private void Expand()
    {
        if (!collapsed) return;
        SetRegion(mainRegion?.Clone());
        collapsed = false;
    }

    private void SetRegion(Region region)
    {
        var previous = window.Region;
        window.Region = region;
        previous?.Dispose();
    }

    private int Scale(int pixels) => Math.Max(1, pixels * window.DeviceDpi / 96);

    private void WindowActivated(object sender, EventArgs args)
    {
        if (IsActive) Reveal();
    }

    private void WindowVisibilityChanged(object sender, EventArgs args)
    {
        if (IsActive) Reveal();
    }

    public void Dispose()
    {
        timer.Dispose();
        window.ResizeBegin -= BeginMove;
        window.ResizeEnd -= EndMove;
        window.Activated -= WindowActivated;
        window.VisibleChanged -= WindowVisibilityChanged;
        mainRegion?.Dispose();
    }
}
