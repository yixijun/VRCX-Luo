using System.Threading.Tasks;

namespace VRCX;

public partial class AppApiCef
{
    public Task<bool> SetDesktopChatboxHotkey(bool enabled, bool translationAvailable, string language)
    {
        var mainForm = MainForm.Instance;
        return mainForm?.IsHandleCreated == true
            ? mainForm.InvokeAsync(() => mainForm.ConfigureDesktopChatbox(enabled, translationAvailable, language))
            : Task.FromResult(false);
    }
}
