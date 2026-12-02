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
    private readonly Timer expandTimer = new() { Interval = 15 };
    private readonly Timer dragTimer = new() { Interval = 15 };
    private int preferredWidth;
    private Edge dock;
    private Rectangle workArea;
    private bool autoHide;
    private string dragMode;
    private Rectangle dragBounds;
    private Point dragOrigin;
    private Rectangle? clip;
    private bool collapsed;
    private bool animate = true;
    private bool keepOpen;
    private long expandStarted;
    private long holdUntil;
    private long? outsideSince;

    internal DesktopFriendsSidebar(Form window, int preferredWidth, Rectangle workArea, Action<int> rememberWidth, Action<string> dockChanged)
    {
        this.window = window;
        this.preferredWidth = preferredWidth > 0 ? preferredWidth : 420;
        this.workArea = workArea;
        this.rememberWidth = rememberWidth;
        this.dockChanged = dockChanged;
        timer.Tick += (_, _) => UpdatePointer(Cursor.Position, Environment.TickCount64);
        expandTimer.Tick += (_, _) => UpdateExpansion();
        dragTimer.Tick += (_, _) => UpdateDrag();
        window.SizeChanged += WindowSizeChanged;
        window.Activated += WindowActivated;
        window.VisibleChanged += WindowVisibilityChanged;

        _ = window.Handle;
        var width = (int)Math.Min(Math.Max(window.MinimumSize.Width, this.preferredWidth * (long)window.DeviceDpi / 96), workArea.Width);
        window.Bounds = new Rectangle(workArea.Location, new Size(width, workArea.Height));
    }

    internal void SetPresentation(bool holdOpen, bool motion)
    {
        keepOpen = holdOpen;
        animate = motion;
        if (holdOpen)
            Reveal();
        else if (!motion && expandTimer.Enabled)
            Expand();
    }

    internal void Configure(bool hideAtEdge, string side)
    {
        autoHide = hideAtEdge;
        Reveal();
        if (side is "left" or "right")
        {
            workArea = Screen.FromHandle(window.Handle).WorkingArea;
            dock = side == "left" ? Edge.Left : Edge.Right;
            SnapToEdge();
        }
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
        if (!autoHide || !window.Visible || window.WindowState != FormWindowState.Normal || dragTimer.Enabled || keepOpen)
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
                StartExpansion(now);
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
        ClipWidth(EdgeStrip(bounds).Width);
        collapsed = true;
        outsideSince = null;
    }

    private Rectangle EdgeStrip(Rectangle bounds)
    {
        var width = Math.Min(bounds.Width, Scale(13));
        var x = dock == Edge.Left ? bounds.Left : bounds.Right - width;
        return new Rectangle(x, bounds.Top, width, bounds.Height);
    }

    internal void BeginPointerDrag(string mode)
    {
        if (mode is not ("move" or "left" or "right") || (Control.MouseButtons & MouseButtons.Left) == 0)
            return;

        Reveal();
        dragMode = mode;
        dragOrigin = Cursor.Position;
        dragBounds = window.Bounds;
        dragTimer.Start();
    }

    private void UpdateDrag()
    {
        if ((Control.MouseButtons & MouseButtons.Left) == 0)
        {
            EndDrag();
            return;
        }

        var pointer = Cursor.Position;
        var dx = pointer.X - dragOrigin.X;
        if (dragMode == "move")
        {
            window.Location = new Point(dragBounds.Left + dx, dragBounds.Top + pointer.Y - dragOrigin.Y);
            return;
        }

        var fromLeft = dragMode == "left";
        var limit = fromLeft ? dragBounds.Right - workArea.Left : workArea.Right - dragBounds.Left;
        var minimum = window.MinimumSize.Width;
        var width = Math.Clamp(dragBounds.Width + (fromLeft ? -dx : dx), minimum, Math.Max(minimum, limit));
        window.Bounds = new Rectangle(fromLeft ? dragBounds.Right - width : dragBounds.Left,
            dragBounds.Top, width, dragBounds.Height);
    }

    private void EndDrag()
    {
        dragTimer.Stop();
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

    private void Expand()
    {
        if (!collapsed && !expandTimer.Enabled) return;
        expandTimer.Stop();
        collapsed = false;
        ClipWidth(window.Width);
    }

    private void StartExpansion(long now)
    {
        outsideSince = null;
        holdUntil = now + 600;
        if (animate && SystemInformation.IsMenuAnimationEnabled)
        {
            expandStarted = now;
            collapsed = false;
            expandTimer.Start();
        }
        else
        {
            Expand();
        }
    }

    private void UpdateExpansion()
    {
        var progress = Math.Clamp((Environment.TickCount64 - expandStarted) / 165d, 0, 1);
        if (progress >= 1)
        {
            Expand();
            return;
        }

        var bounds = window.Bounds;
        var start = EdgeStrip(bounds).Width;
        var eased = 1 - Math.Pow(1 - progress, 3);
        ClipWidth(start + (int)Math.Round((bounds.Width - start) * eased));
    }

    private void ClipWidth(int width)
    {
        var x = dock == Edge.Left ? 0 : window.Width - width;
        var bounds = new Rectangle(x, 0, width, window.Height);
        if (clip == bounds) return;
        var previous = window.Region;
        window.Region = new Region(bounds);
        clip = bounds;
        previous?.Dispose();
    }

    private int Scale(int pixels) => Math.Max(1, pixels * window.DeviceDpi / 96);

    private void WindowActivated(object sender, EventArgs args)
    {
        var now = Environment.TickCount64;
        if (collapsed)
            StartExpansion(now);
        else
        {
            outsideSince = null;
            holdUntil = now + 1000;
        }
    }

    private void WindowSizeChanged(object sender, EventArgs args)
    {
        if (expandTimer.Enabled)
            Expand();
        else if (clip.HasValue)
            ClipWidth(collapsed ? EdgeStrip(window.Bounds).Width : window.Width);
    }

    private void WindowVisibilityChanged(object sender, EventArgs args)
    {
        Reveal();
    }

    public void Dispose()
    {
        timer.Dispose();
        expandTimer.Dispose();
        dragTimer.Dispose();
        window.SizeChanged -= WindowSizeChanged;
        window.Activated -= WindowActivated;
        window.VisibleChanged -= WindowVisibilityChanged;
    }
}
