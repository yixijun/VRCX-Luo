using System.Windows.Forms;

namespace VRCX;

public partial class MainForm
{
    private DesktopChatboxHotkey desktopChatboxHotkey;

    internal bool ConfigureDesktopChatbox(
        bool enabled, bool translationAvailable, string language, string palette,
        int key, int modifiers, bool autoSize, int sendKey, int sendModifiers, bool sendTranslation, bool showPreview,
        int oscPort)
    {
        if (desktopChatboxHotkey is null)
        {
            if (!enabled)
                return true;
            desktopChatboxHotkey = new DesktopChatboxHotkey(this);
            HandleDestroyed += (_, _) =>
            {
                desktopChatboxHotkey?.Dispose();
                desktopChatboxHotkey = null;
            };
        }
        return desktopChatboxHotkey.Configure(
            enabled, translationAvailable, language, palette, key, modifiers, autoSize, sendKey, sendModifiers, sendTranslation, showPreview,
            oscPort);
    }

    protected override void WndProc(ref Message message)
    {
        if (desktopChatboxHotkey?.HandleMessage(message) != true)
            base.WndProc(ref message);
    }
}
