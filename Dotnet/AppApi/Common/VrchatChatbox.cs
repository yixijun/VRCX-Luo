using System.Threading.Tasks;

namespace VRCX;

public partial class AppApi
{
    public virtual Task<string> GetChatboxDeviceInfo() => Task.FromResult("{}");

    public bool SendVrchatChatbox(string message, int port, bool notify)
    {
        return IsGameRunning() && VrchatChatbox.Send(message, port, notify);
    }
}
