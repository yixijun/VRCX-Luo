using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace VRCX;

internal sealed class DesktopChatboxWindow : Form
{
    private readonly Color frameColor;
    private readonly Color accentColor;
    private readonly Color mutedColor;
    private readonly Color warningColor;
    private readonly Font titleFont;
    private readonly Font editorFont;
    private readonly Func<string, string, Task<string>> runInRenderer;
    private readonly TextBox message;
    private readonly Button translate;
    private readonly Button send;
    private readonly Label status;
    private readonly Label counter;
    private readonly DesktopChatboxText text;
    private bool busy;

    internal DesktopChatboxWindow(
        string language, bool canTranslate, Func<string, string, Task<string>> runInRenderer, Rectangle workArea)
    {
        this.runInRenderer = runInRenderer;
        text = DesktopChatboxText.ForLanguage(language);
        var highContrast = SystemInformation.HighContrast;
        var surface = highContrast ? SystemColors.Window : Color.FromArgb(17, 33, 46);
        var input = highContrast ? SystemColors.Window : Color.FromArgb(8, 23, 34);
        var buttonSurface = highContrast ? SystemColors.Control : Color.FromArgb(32, 57, 72);
        frameColor = highContrast ? SystemColors.WindowText : Color.FromArgb(51, 87, 102);
        accentColor = highContrast ? SystemColors.Highlight : Color.FromArgb(124, 229, 233);
        var accentText = highContrast ? SystemColors.HighlightText : Color.FromArgb(10, 38, 47);
        mutedColor = highContrast ? SystemColors.WindowText : Color.FromArgb(174, 201, 214);
        warningColor = highContrast ? SystemColors.WindowText : Color.FromArgb(255, 171, 161);
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = SystemFonts.MessageBoxFont;
        titleFont = new Font(Font.FontFamily, 12F, FontStyle.Bold);
        editorFont = new Font(Font.FontFamily, 11F);
        Text = text.Title;
        BackColor = surface;
        ForeColor = highContrast ? SystemColors.WindowText : Color.FromArgb(235, 246, 250);
        FormBorderStyle = FormBorderStyle.None;
        DoubleBuffered = true;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        ClientSize = new Size(520, 230);
        Load += (_, _) =>
        {
            Location = new Point(
                workArea.Left + Math.Max(0, (workArea.Width - Width) / 2),
                Math.Max(workArea.Top, workArea.Bottom - Height - ScalePixels(52)));
        };
        Resize += (_, _) => UpdateWindowRegion();
        UpdateWindowRegion();
        Deactivate += (_, _) => TopMost = false;

        var layout = new TableLayoutPanel
        {
            ColumnCount = 1,
            RowCount = 3,
            Dock = DockStyle.Fill,
            Padding = new Padding(16, 12, 16, 14)
        };
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        Controls.Add(layout);

        var header = CreateBar(new Padding(0, 0, 0, 10), 3);
        var title = new Label
        {
            Text = text.Title,
            Font = titleFont,
            AutoSize = true,
            Anchor = AnchorStyles.Left,
            Margin = Padding.Empty
        };
        counter = new Label { AutoSize = true, Anchor = AnchorStyles.Right, Margin = new Padding(0, 0, 10, 0) };
        var close = CreateButton("×", surface, mutedColor, 28, 28);
        close.AccessibleName = text.Cancel;
        close.Font = titleFont;
        close.Margin = Padding.Empty;
        close.Click += (_, _) => Close();
        header.Controls.Add(title, 0, 0);
        header.Controls.Add(counter, 1, 0);
        header.Controls.Add(close, 2, 0);
        layout.Controls.Add(header, 0, 0);
        EnableHeaderDrag(header, title, counter);

        var editor = new Panel
        {
            Dock = DockStyle.Fill,
            BackColor = input,
            Margin = Padding.Empty,
            Padding = new Padding(12, 10, 12, 10)
        };
        editor.Resize += (_, _) => RoundControl(editor, ScalePixels(10));
        editor.Paint += (_, args) => PaintBorder(args.Graphics, editor.ClientRectangle,
            ScalePixels(10), message.Focused ? accentColor : frameColor);
        layout.Controls.Add(editor, 0, 1);

        message = new TextBox
        {
            AccessibleName = text.Title,
            PlaceholderText = text.Placeholder,
            Margin = new Padding(0),
            Dock = DockStyle.Fill,
            BackColor = input,
            ForeColor = ForeColor,
            BorderStyle = BorderStyle.None,
            Font = editorFont,
            Multiline = true,
            AcceptsReturn = true,
            MaxLength = 4096
        };
        message.TextChanged += (_, _) => UpdateState();
        message.GotFocus += (_, _) => editor.Invalidate();
        message.LostFocus += (_, _) => editor.Invalidate();
        editor.Controls.Add(message);

        var footer = CreateBar(new Padding(0, 12, 0, 0), 2);
        status = new Label
        {
            Dock = DockStyle.Fill,
            AutoEllipsis = true,
            TextAlign = ContentAlignment.MiddleLeft,
            Margin = new Padding(0, 0, 10, 0)
        };
        var actions = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = Padding.Empty };
        send = CreateButton(text.Send, accentColor, accentText, 82, 34);
        translate = CreateButton(text.Translate, buttonSurface, ForeColor, 92, 34);
        translate.Visible = canTranslate;
        translate.Margin = new Padding(0, 0, 8, 0);
        send.Click += async (_, _) => await Run("send");
        translate.Click += async (_, _) => await Run("translate");
        actions.Controls.AddRange([translate, send]);
        footer.Controls.Add(status, 0, 0);
        footer.Controls.Add(actions, 1, 0);
        layout.Controls.Add(footer, 0, 2);
        ActiveControl = message;
        UpdateState();
    }

    private static TableLayoutPanel CreateBar(Padding margin, int columns)
    {
        var bar = new TableLayoutPanel
        {
            AutoSize = true,
            ColumnCount = columns,
            RowCount = 1,
            Dock = DockStyle.Fill,
            Margin = margin
        };
        bar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        for (var column = 1; column < columns; column++)
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        return bar;
    }

    private Button CreateButton(string label, Color background, Color foreground, int width, int height)
    {
        return new ChatboxButton(frameColor, accentColor, mutedColor)
        {
            Text = label,
            Size = new Size(width, height),
            Margin = Padding.Empty,
            Cursor = Cursors.Hand,
            FlatStyle = FlatStyle.Flat,
            UseVisualStyleBackColor = false,
            ForeColor = foreground,
            BackColor = background
        };
    }

    private void EnableHeaderDrag(params Control[] targets)
    {
        var dragOffset = Point.Empty;
        foreach (var target in targets)
        {
            target.MouseDown += (_, args) =>
            {
                if (args.Button == MouseButtons.Left)
                    dragOffset = PointToClient(Cursor.Position);
            };
            target.MouseMove += (_, args) =>
            {
                if (args.Button == MouseButtons.Left && target.Capture)
                    Location = new Point(Cursor.Position.X - dragOffset.X, Cursor.Position.Y - dragOffset.Y);
            };
        }
    }

    private int ScalePixels(int pixels) => Math.Max(1, pixels * DeviceDpi / 96);

    private void UpdateWindowRegion() => RoundControl(this, ScalePixels(16));

    private static void RoundControl(Control control, int radius)
    {
        if (control.Width < radius * 2 || control.Height < radius * 2)
            return;
        var previous = control.Region;
        control.Region = TrayDrawing.CreateRoundedRegion(control.ClientRectangle, radius);
        previous?.Dispose();
    }

    protected override void OnPaint(PaintEventArgs args)
    {
        base.OnPaint(args);
        PaintBorder(args.Graphics, ClientRectangle, ScalePixels(16), frameColor);
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (!disposing)
            return;
        titleFont?.Dispose();
        editorFont?.Dispose();
    }

    private static void PaintBorder(Graphics graphics, Rectangle bounds, int radius, Color color)
    {
        bounds.Inflate(-1, -1);
        if (bounds.Width < radius * 2 || bounds.Height < radius * 2)
            return;
        graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using var path = TrayDrawing.CreateRoundedPath(bounds, radius);
        using var pen = new Pen(color);
        graphics.DrawPath(pen, path);
    }

    private sealed class ChatboxButton : Button
    {
        private readonly Color hoverColor;
        private readonly Color focusColor;
        private readonly Color disabledText;

        internal ChatboxButton(Color hoverColor, Color focusColor, Color disabledText)
        {
            this.hoverColor = hoverColor;
            this.focusColor = focusColor;
            this.disabledText = disabledText;
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            MouseEnter += (_, _) => Invalidate();
            MouseLeave += (_, _) => Invalidate();
            MouseDown += (_, _) => Invalidate();
            MouseUp += (_, _) => Invalidate();
        }

        protected override void OnPaint(PaintEventArgs args)
        {
            var bounds = ClientRectangle;
            bounds.Inflate(-1, -1);
            if (bounds.Width <= 0 || bounds.Height <= 0)
                return;
            var parentColor = Parent?.BackColor ?? BackColor;
            var fill = BackColor;
            if (!Enabled)
                fill = TrayDrawing.Blend(fill, parentColor, 0.82F);
            else if (bounds.Contains(PointToClient(Cursor.Position)))
                fill = TrayDrawing.Blend(fill, hoverColor, Capture ? 0.42F : 0.22F);

            args.Graphics.Clear(parentColor);
            args.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            var radius = Math.Min(bounds.Height / 2, DeviceDpi * 8 / 96);
            using var path = TrayDrawing.CreateRoundedPath(bounds, Math.Max(1, radius));
            using var brush = new SolidBrush(fill);
            args.Graphics.FillPath(brush, path);
            if (Focused && ShowFocusCues)
            {
                using var pen = new Pen(focusColor);
                args.Graphics.DrawPath(pen, path);
            }
            TextRenderer.DrawText(
                args.Graphics, Text, Font, ClientRectangle, Enabled ? ForeColor : disabledText,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
        }
    }

    internal void ShowForGame()
    {
        TopMost = true;
        if (!Visible)
            Show();
        Activate();
        message.Focus();
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        switch (keyData)
        {
            case Keys.Escape:
                Close();
                return true;
            case Keys.Control | Keys.Enter:
                if (send.Enabled)
                    _ = Run("send");
                return true;
            default:
                return base.ProcessCmdKey(ref msg, keyData);
        }
    }

    private void UpdateState(string feedback = null, bool error = false)
    {
        var draft = message.Text.ReplaceLineEndings("\n").Trim();
        var overLimit = draft.Length > 144 || draft.Count(c => c == '\n') >= 9;
        send.Enabled = !busy && draft.Length > 0 && !overLimit;
        translate.Enabled = !busy && draft.Length != 0;
        counter.Text = $"{draft.Length} / 144";
        counter.ForeColor = overLimit ? warningColor : mutedColor;
        status.ForeColor = error || overLimit ? warningColor : mutedColor;
        status.Text = feedback ?? (overLimit ? text.Limit : "Ctrl+Enter  ·  Esc");
    }

    private async Task Run(string operation)
    {
        if (busy)
            return;

        var sending = operation == "send";
        busy = true;
        message.ReadOnly = true;
        UpdateState(sending ? text.Sending : text.Translating);
        string result;
        try
        {
            result = await runInRenderer(operation, message.Text);
        }
        catch
        {
            result = null;
        }

        if (IsDisposed)
            return;
        if (sending && result == "sent")
        {
            Close();
            return;
        }

        busy = false;
        message.ReadOnly = false;
        if (!sending && !string.IsNullOrWhiteSpace(result))
        {
            message.Text = result;
            message.SelectionStart = message.TextLength;
            UpdateState(text.Translated);
        }
        else
        {
            UpdateState(sending ? text.SendFailed : text.TranslateFailed, error: true);
        }
        message.Focus();
    }

    private sealed record DesktopChatboxText(
        string Title, string Placeholder, string Send, string Translate, string Cancel, string Sending,
        string Translating, string Translated, string SendFailed, string TranslateFailed, string Limit)
    {
        public static DesktopChatboxText ForLanguage(string language) => language switch
        {
            "zh-CN" => new("VRChat 快捷聊天", "输入要发送的消息", "发送", "翻译", "取消", "正在发送…",
                "正在翻译…", "译文已填入，确认后发送。", "发送失败，请检查游戏和 OSC 设置。", "翻译失败，原文已保留。",
                "最多 144 个字符、9 行。"),
            "zh-TW" => new("VRChat 快捷聊天", "輸入要傳送的訊息", "傳送", "翻譯", "取消", "正在傳送…",
                "正在翻譯…", "譯文已填入，確認後傳送。", "傳送失敗，請檢查遊戲和 OSC 設定。", "翻譯失敗，原文已保留。",
                "最多 144 個字元、9 行。"),
            _ => new("VRChat Quick Chat", "Type a message", "Send", "Translate", "Cancel", "Sending…",
                "Translating…", "Review the translation before sending.", "Could not send. Check VRChat and OSC settings.",
                "Translation failed. Original text kept.", "Up to 144 characters and 9 lines.")
        };
    }
}
