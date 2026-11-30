using System.Threading.Tasks;

namespace VRCX;

public partial class AppApiCef
{
    public Task<bool> SetDesktopChatboxHotkey(
        bool enabled, bool translationAvailable, string language, string palette,
        int key, int modifiers, bool autoSize, int sendKey, int sendModifiers,
        bool sendTranslation = false, bool showPreview = true, int oscPort = 9000)
    {
        var mainForm = MainForm.Instance;
        return mainForm?.IsHandleCreated == true
            ? mainForm.InvokeAsync(() => mainForm.ConfigureDesktopChatbox(
                enabled, translationAvailable, language, palette, key, modifiers, autoSize, sendKey, sendModifiers, sendTranslation, showPreview,
                oscPort))
            : Task.FromResult(false);
    }
}
