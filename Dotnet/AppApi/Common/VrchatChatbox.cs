namespace VRCX;

public partial class AppApi
{
    public bool SendVrchatChatbox(string message, int port, bool notify)
    {
        return IsGameRunning() && VrchatChatbox.Send(message, port, notify);
    }
}
