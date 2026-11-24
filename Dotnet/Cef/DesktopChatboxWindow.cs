using System;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace VRCX;

internal sealed class DesktopChatboxWindow : WinformBase
{
    private readonly Func<string, string, Task<string>> runInRenderer;
    private readonly TextBox message;
    private readonly Button translate;
    private readonly Button send;
    private readonly Label status;
    private readonly DesktopChatboxText text;
    private bool busy;

    internal DesktopChatboxWindow(
        string language, bool canTranslate, Func<string, string, Task<string>> runInRenderer, Rectangle workArea)
    {
        this.runInRenderer = runInRenderer;
        text = DesktopChatboxText.ForLanguage(language);
        var dark = WinformThemer.GetGlobalTheme() > 0;
        var foreground = dark ? Color.WhiteSmoke : SystemColors.ControlText;
        var surface = dark ? Color.FromArgb(24, 24, 27) : SystemColors.Control;
        var input = dark ? Color.FromArgb(38, 38, 42) : SystemColors.Window;
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = SystemFonts.MessageBoxFont;
        Text = text.Title;
        BackColor = surface;
        ForeColor = foreground;
        FormBorderStyle = FormBorderStyle.FixedToolWindow;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        ClientSize = new Size(492, 176);
        Load += (_, _) =>
        {
            Location = new Point(
                workArea.Left + Math.Max(0, (workArea.Width - Width) / 2),
                workArea.Bottom - Height - 48 * DeviceDpi / 96);
        };
        Deactivate += (_, _) => TopMost = false;

        var layout = new TableLayoutPanel
        {
            ColumnCount = 1,
            RowCount = 3,
            Dock = DockStyle.Fill,
            Padding = new Padding(12)
        };
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        Controls.Add(layout);

        message = new TextBox
        {
            AccessibleName = text.Title,
            PlaceholderText = text.Placeholder,
            Margin = new Padding(0),
            Dock = DockStyle.Fill,
            BackColor = input,
            ForeColor = foreground,
            Multiline = true,
            AcceptsReturn = true,
            MaxLength = 4096,
            ScrollBars = ScrollBars.Vertical
        };
        message.TextChanged += (_, _) => UpdateState();
        layout.Controls.Add(message, 0, 0);

        status = new Label { AutoSize = true, Margin = new Padding(0, 6, 0, 5) };
        layout.Controls.Add(status, 0, 1);

        var actions = new FlowLayoutPanel
        {
            AutoSize = true,
            Dock = DockStyle.Fill,
            FlowDirection = FlowDirection.RightToLeft,
            WrapContents = false,
            Margin = new Padding(0)
        };
        layout.Controls.Add(actions, 0, 2);
        send = new Button { Text = text.Send, AutoSize = true };
        translate = new Button { Text = text.Translate, AutoSize = true, Visible = canTranslate };
        var cancel = new Button { Text = text.Cancel, AutoSize = true };
        send.Click += async (_, _) => await Run("send");
        translate.Click += async (_, _) => await Run("translate");
        cancel.Click += (_, _) => Close();
        actions.Controls.AddRange([send, translate, cancel]);
        ActiveControl = message;
        UpdateState();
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

    private void UpdateState(string feedback = null)
    {
        var draft = message.Text.ReplaceLineEndings("\n").Trim();
        send.Enabled = !busy && draft.Length is > 0 and <= 144 && draft.Count(c => c == '\n') < 9;
        translate.Enabled = !busy && draft.Length != 0;
        status.Text = $"{draft.Length}/144  ·  {feedback ?? "Ctrl+Enter"}";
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
            UpdateState(sending ? text.SendFailed : text.TranslateFailed);
        }
        message.Focus();
    }

    private sealed record DesktopChatboxText(
        string Title, string Placeholder, string Send, string Translate, string Cancel, string Sending,
        string Translating, string Translated, string SendFailed, string TranslateFailed)
    {
        public static DesktopChatboxText ForLanguage(string language) => language switch
        {
            "zh-CN" => new("VRChat 快捷聊天", "输入要发送的消息", "发送", "翻译", "取消", "正在发送…",
                "正在翻译…", "译文已填入，确认后发送。", "发送失败，请检查游戏和 OSC 设置。", "翻译失败，原文已保留。"),
            "zh-TW" => new("VRChat 快捷聊天", "輸入要傳送的訊息", "傳送", "翻譯", "取消", "正在傳送…",
                "正在翻譯…", "譯文已填入，確認後傳送。", "傳送失敗，請檢查遊戲和 OSC 設定。", "翻譯失敗，原文已保留。"),
            _ => new("VRChat Quick Chat", "Type a message", "Send", "Translate", "Cancel", "Sending…",
                "Translating…", "Review the translation before sending.", "Could not send. Check VRChat and OSC settings.",
                "Translation failed. Your original text was kept.")
        };
    }
}
