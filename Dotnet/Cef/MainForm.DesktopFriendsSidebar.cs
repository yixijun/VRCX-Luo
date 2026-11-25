namespace VRCX;

public partial class MainForm
{
    private DesktopFriendsSidebar desktopFriendsSidebar;

    internal bool ConfigureDesktopFriendsSidebar(bool enabled, bool autoHide)
    {
        if (desktopFriendsSidebar is null)
        {
            if (!enabled) return true;
            desktopFriendsSidebar = new DesktopFriendsSidebar(this);
            HandleDestroyed += (_, _) =>
            {
                desktopFriendsSidebar?.Dispose();
                desktopFriendsSidebar = null;
            };
        }

        desktopFriendsSidebar.Configure(enabled, autoHide);
        return true;
    }
}
