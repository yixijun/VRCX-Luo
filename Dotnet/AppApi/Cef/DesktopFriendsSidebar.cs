using System.Threading.Tasks;

namespace VRCX;

public partial class AppApiCef
{
    public Task<bool> SetDesktopFriendsSidebar(bool enabled, bool autoHide, string side = "")
    {
        var mainForm = MainForm.Instance;
        return mainForm?.IsHandleCreated == true
            ? mainForm.InvokeAsync(() => mainForm.ConfigureDesktopFriendsSidebar(enabled, autoHide, side))
            : Task.FromResult(false);
    }
}
