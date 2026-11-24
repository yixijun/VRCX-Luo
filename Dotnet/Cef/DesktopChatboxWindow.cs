using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace VRCX;

internal sealed class DesktopChatboxWindow : Form
{
    private DesktopChatboxPalette palette;
    private readonly Font titleFont;
    private readonly Font editorFont;
    private readonly Func<string, string, Task<string>> runInRenderer;
    private readonly ChatboxEditor message;
    private readonly Panel editor;
    private readonly ChatboxButton close;
    private readonly ChatboxButton translate;
    private readonly ChatboxButton send;
    private readonly Label status;
    private readonly Label counter;
    private readonly DesktopChatboxText text;
    private bool autoSize;
    private Keys sendShortcut;
    private bool positioned;
    private bool busy;
    private bool draftOverLimit;
    private bool statusError;
    private string lastTranslationSource;
    private string lastTranslationOutput;

    internal DesktopChatboxWindow(
        string language, bool canTranslate, Func<string, string, Task<string>> runInRenderer,
        Rectangle workArea, DesktopChatboxPalette palette, bool autoSize, Keys sendShortcut)
    {
        this.runInRenderer = runInRenderer;
        text = DesktopChatboxText.ForLanguage(language);
        this.palette = palette;
        this.autoSize = autoSize;
        this.sendShortcut = sendShortcut;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = SystemFonts.MessageBoxFont;
        titleFont = new Font(Font.FontFamily, 12F, FontStyle.Bold);
        editorFont = new Font(Font.FontFamily, 11F);
        Text = text.Title;
        FormBorderStyle = FormBorderStyle.None;
        DoubleBuffered = true;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        ClientSize = new Size(520, 230);
        Load += (_, _) =>
        {
            FitToDraft(workArea);
            Location = new Point(
                workArea.Left + Math.Max(0, (workArea.Width - Width) / 2),
                Math.Max(workArea.Top, workArea.Bottom - Height - ScalePixels(52)));
            positioned = true;
        };
        Shown += (_, _) => FitToDraft();
        DpiChanged += (_, _) => BeginInvoke(new Action(FitToDraft));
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
        close = CreateButton("×", 28, 28);
        close.AccessibleName = text.Cancel;
        close.Font = titleFont;
        close.Margin = Padding.Empty;
        close.Click += (_, _) => Close();
        header.Controls.Add(title, 0, 0);
        header.Controls.Add(counter, 1, 0);
        header.Controls.Add(close, 2, 0);
        layout.Controls.Add(header, 0, 0);
        EnableHeaderDrag(header, title, counter);

        editor = new Panel
        {
            Dock = DockStyle.Fill,
            Margin = Padding.Empty,
            Padding = new Padding(12, 10, 12, 10)
        };
        editor.Resize += (_, _) => RoundControl(editor, ScalePixels(10));
        editor.Paint += (_, args) => PaintBorder(args.Graphics, editor.ClientRectangle,
            ScalePixels(10), message.Focused ? this.palette.Ring : this.palette.InputBorder);
        layout.Controls.Add(editor, 0, 1);

        message = new ChatboxEditor(this)
        {
            AccessibleName = text.Title,
            PlaceholderText = text.Placeholder,
            Margin = new Padding(0),
            Dock = DockStyle.Fill,
            BorderStyle = BorderStyle.None,
            Font = editorFont,
            Multiline = true,
            AcceptsReturn = true,
            MaxLength = 4096
        };
        message.TextChanged += (_, _) =>
        {
            UpdateState();
            FitToDraft();
        };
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
        send = CreateButton(text.Send, 82, 34);
        translate = CreateButton(text.Translate, 92, 34);
        translate.Visible = canTranslate;
        translate.Margin = new Padding(0, 0, 8, 0);
        send.Click += async (_, _) => await Run("send");
        translate.Click += async (_, _) => await Run("translate");
        actions.Controls.AddRange([translate, send]);
        footer.Controls.Add(status, 0, 0);
        footer.Controls.Add(actions, 1, 0);
        layout.Controls.Add(footer, 0, 2);
        ActiveControl = message;
        ApplyPalette(palette);
        UpdateState();
    }

    internal void ApplyPalette(DesktopChatboxPalette next)
    {
        palette = next;
        BackColor = next.Surface;
        ForeColor = next.Foreground;
        editor.BackColor = next.Input;
        message.BackColor = next.Input;
        message.ForeColor = next.Foreground;
        close.ApplyPalette(next.Surface, next.Muted, next);
        send.ApplyPalette(next.Primary, next.PrimaryForeground, next);
        translate.ApplyPalette(next.Secondary, next.SecondaryForeground, next);
        UpdateStatusColors();
        editor.Invalidate();
        Invalidate();
    }

    internal void ApplyOptions(DesktopChatboxPalette next, bool canTranslate, bool resizeToText, Keys shortcut)
    {
        ApplyPalette(next);
        translate.Visible = canTranslate;
        var previousHint = SendShortcutHint;
        sendShortcut = shortcut;
        if (status.Text == previousHint)
            status.Text = SendShortcutHint;
        if (autoSize != resizeToText)
        {
            autoSize = resizeToText;
            FitToDraft();
        }
    }

    private void FitToDraft()
    {
        if (positioned && !IsDisposed)
            FitToDraft(Screen.FromControl(this).WorkingArea);
    }

    private void FitToDraft(Rectangle area)
    {
        var bottom = Bottom;
        var width = Math.Min(ScalePixels(520), Math.Max(1, area.Width - ScalePixels(24)));
        if (ClientSize.Width != width)
            ClientSize = new Size(width, ClientSize.Height);
        var height = ScalePixels(230);
        if (autoSize)
        {
            var lines = message.IsHandleCreated ? message.GetLineFromCharIndex(message.TextLength) + 1 : 1;
            var chrome = Math.Max(ScalePixels(124), ClientSize.Height - message.Height);
            var lineHeight = (int)Math.Ceiling(message.Font.GetHeight(DeviceDpi));
            height = chrome + Math.Clamp(lines, 2, 9) * lineHeight + ScalePixels(5);
        }
        height = Math.Min(height, Math.Max(1, area.Height - ScalePixels(24)));
        if (ClientSize.Height != height)
            ClientSize = new Size(width, height);
        if (positioned)
            Location = new Point(
                Math.Clamp(Left, area.Left, Math.Max(area.Left, area.Right - Width)),
                Math.Clamp(bottom - Height, area.Top, Math.Max(area.Top, area.Bottom - Height)));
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

    private static ChatboxButton CreateButton(string label, int width, int height)
    {
        return new ChatboxButton
        {
            Text = label,
            Size = new Size(width, height),
            Margin = Padding.Empty,
            Cursor = Cursors.Hand,
            FlatStyle = FlatStyle.Flat,
            UseVisualStyleBackColor = false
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
        PaintBorder(args.Graphics, ClientRectangle, ScalePixels(16), palette.Border);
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
        private DesktopChatboxPalette palette;

        internal ChatboxButton()
        {
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            MouseEnter += (_, _) => Invalidate();
            MouseLeave += (_, _) => Invalidate();
            MouseDown += (_, _) => Invalidate();
            MouseUp += (_, _) => Invalidate();
        }

        internal void ApplyPalette(Color background, Color foreground, DesktopChatboxPalette next)
        {
            palette = next;
            BackColor = background;
            ForeColor = foreground;
            Invalidate();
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
                fill = TrayDrawing.Blend(fill, palette.Hover, Capture ? 0.24F : 0.12F);

            args.Graphics.Clear(parentColor);
            args.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            var radius = Math.Min(bounds.Height / 2, DeviceDpi * 8 / 96);
            using var path = TrayDrawing.CreateRoundedPath(bounds, Math.Max(1, radius));
            using var brush = new SolidBrush(fill);
            args.Graphics.FillPath(brush, path);
            if (Focused && ShowFocusCues)
            {
                using var pen = new Pen(palette.Ring);
                args.Graphics.DrawPath(pen, path);
            }
            TextRenderer.DrawText(
                args.Graphics, Text, Font, ClientRectangle, Enabled ? ForeColor : palette.Muted,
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

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData) =>
        TryHandleShortcut(ref msg, keyData) || base.ProcessCmdKey(ref msg, keyData);

    private bool TryHandleShortcut(ref Message msg, Keys keyData)
    {
        if (message.Focused && message.ImeComposing)
            return false;
        if (keyData == Keys.Escape)
        {
            Close();
            return true;
        }
        if (keyData == sendShortcut && (sendShortcut != Keys.Enter || message.Focused))
        {
            if (send.Enabled && (msg.LParam.ToInt64() & (1L << 30)) == 0)
                _ = Run("send");
            return true;
        }
        if (message.Focused && sendShortcut == Keys.Enter && keyData == (Keys.Shift | Keys.Enter))
        {
            if (!message.ReadOnly)
                message.SelectedText = Environment.NewLine;
            return true;
        }
        return false;
    }

    private string SendShortcutHint
    {
        get
        {
            if (sendShortcut == Keys.Enter)
                return text.EnterShortcutHint;
            var key = sendShortcut & Keys.KeyCode;
            var keyLabel = key == Keys.Enter ? "Enter" : (int)key is >= 48 and <= 57
                ? ((char)(int)key).ToString()
                : key.ToString();
            return $"{((sendShortcut & Keys.Control) != 0 ? "Ctrl+" : "")}" +
                   $"{((sendShortcut & Keys.Alt) != 0 ? "Alt+" : "")}" +
                   $"{((sendShortcut & Keys.Shift) != 0 ? "Shift+" : "")}{keyLabel}  ·  Esc";
        }
    }

    private void UpdateState(string feedback = null, bool error = false)
    {
        var draft = message.Text.ReplaceLineEndings("\n").Trim();
        draftOverLimit = draft.Length > 144 || draft.Count(c => c == '\n') >= 9;
        statusError = error;
        send.Enabled = !busy && draft.Length > 0 && !draftOverLimit;
        translate.Enabled = !busy && draft.Length != 0;
        counter.Text = $"{draft.Length} / 144";
        status.Text = feedback ?? (draftOverLimit ? text.Limit : SendShortcutHint);
        UpdateStatusColors();
    }

    private void UpdateStatusColors()
    {
        counter.ForeColor = draftOverLimit ? palette.Destructive : palette.Muted;
        status.ForeColor = statusError || draftOverLimit ? palette.Destructive : palette.Muted;
    }

    private async Task Run(string operation)
    {
        if (busy)
            return;

        var sending = operation == "send";
        var source = !sending && message.Text == lastTranslationOutput ? lastTranslationSource : message.Text;
        busy = true;
        message.ReadOnly = true;
        UpdateState(sending ? text.Sending : text.Translating);
        string result;
        try
        {
            result = await runInRenderer(operation, source);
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
            lastTranslationSource = source;
            lastTranslationOutput = message.Text;
            message.SelectionStart = message.TextLength;
            UpdateState(text.Translated);
        }
        else
        {
            UpdateState(sending ? text.SendFailed : text.TranslateFailed, error: true);
        }
        message.Focus();
    }

    private sealed class ChatboxEditor(DesktopChatboxWindow window) : TextBox
    {
        private const int ImeStartComposition = 0x010D;
        private const int ImeEndComposition = 0x010E;
        internal bool ImeComposing { get; private set; }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData) =>
            window.TryHandleShortcut(ref msg, keyData) || base.ProcessCmdKey(ref msg, keyData);

        protected override void WndProc(ref Message message)
        {
            if (message.Msg == ImeStartComposition)
                ImeComposing = true;
            base.WndProc(ref message);
            if (message.Msg == ImeEndComposition)
                ImeComposing = false;
        }

        protected override void OnLostFocus(EventArgs e)
        {
            ImeComposing = false;
            base.OnLostFocus(e);
        }
    }

    private sealed record DesktopChatboxText(
        string Title, string Placeholder, string Send, string Translate, string Cancel, string Sending,
        string Translating, string Translated, string SendFailed, string TranslateFailed, string Limit,
        string EnterShortcutHint)
    {
        public static DesktopChatboxText ForLanguage(string language) => language switch
        {
            "zh-CN" => new("VRChat 快捷聊天", "输入要发送的消息", "发送", "翻译", "取消", "正在发送…",
                "正在翻译…", "译文已填入，确认后发送。", "发送失败，请检查游戏和 OSC 设置。", "翻译失败，原文已保留。",
                "最多 144 个字符、9 行。", "Enter 发送 · Shift+Enter 换行"),
            "zh-TW" => new("VRChat 快捷聊天", "輸入要傳送的訊息", "傳送", "翻譯", "取消", "正在傳送…",
                "正在翻譯…", "譯文已填入，確認後傳送。", "傳送失敗，請檢查遊戲和 OSC 設定。", "翻譯失敗，原文已保留。",
                "最多 144 個字元、9 行。", "Enter 傳送 · Shift+Enter 換行"),
            _ => new("VRChat Quick Chat", "Type a message", "Send", "Translate", "Cancel", "Sending…",
                "Translating…", "Review the translation before sending.", "Could not send. Check VRChat and OSC settings.",
                "Translation failed. Original text kept.", "Up to 144 characters and 9 lines.",
                "Enter to send · Shift+Enter for a new line")
        };
    }
}
