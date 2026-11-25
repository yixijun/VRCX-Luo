using System.Threading.Tasks;

namespace VRCX;

public partial class AppApiCef
{
    public Task<bool> SetDesktopFriendsSidebar(bool enabled, bool autoHide)
    {
        var mainForm = MainForm.Instance;
        return mainForm?.IsHandleCreated == true
            ? mainForm.InvokeAsync(() => mainForm.ConfigureDesktopFriendsSidebar(enabled, autoHide))
            : Task.FromResult(false);
    }
}
