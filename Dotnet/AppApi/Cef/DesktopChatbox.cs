using System.Threading.Tasks;

namespace VRCX;

public partial class AppApiCef
{
    public Task<bool> SetDesktopChatboxHotkey(
        bool enabled, bool translationAvailable, string language, string palette, int key, int modifiers, bool autoSize)
    {
        var mainForm = MainForm.Instance;
        return mainForm?.IsHandleCreated == true
            ? mainForm.InvokeAsync(() => mainForm.ConfigureDesktopChatbox(
                enabled, translationAvailable, language, palette, key, modifiers, autoSize))
            : Task.FromResult(false);
    }
}
