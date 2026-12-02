using System.Threading.Tasks;

namespace VRCX;

public partial class AppApiCef
{
    public Task<bool> SetDesktopFriendsSidebarWindow(bool enabled, bool autoHide, string side = "", string title = "")
    {
        var mainForm = MainForm.Instance;
        return mainForm?.IsHandleCreated == true
            ? mainForm.InvokeAsync(() => mainForm.ConfigureDesktopFriendsSidebar(enabled, autoHide, side, title))
            : Task.FromResult(false);
    }

    public Task SetDesktopFriendsSidebarPresentation(bool keepOpen, bool animate)
    {
        var mainForm = MainForm.Instance;
        return mainForm?.IsHandleCreated == true
            ? mainForm.InvokeAsync(() => mainForm.SetDesktopFriendsSidebarPresentation(keepOpen, animate))
            : Task.CompletedTask;
    }

    public Task BeginDesktopFriendsSidebarDrag(string edge)
    {
        var mainForm = MainForm.Instance;
        return mainForm?.IsHandleCreated == true
            ? mainForm.InvokeAsync(() => mainForm.BeginDesktopFriendsSidebarDrag(edge))
            : Task.CompletedTask;
    }
}
