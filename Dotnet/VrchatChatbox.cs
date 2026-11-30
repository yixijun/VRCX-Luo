using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace VRCX;

internal static class VrchatChatbox
{
    internal static bool Send(string message, int port, bool notify) =>
        SendPacket(BuildPacket(message, notify), port);

    internal static bool SendTyping(bool active, int port)
    {
        using var packet = new MemoryStream();
        WriteOscString(packet, "/chatbox/typing");
        WriteOscString(packet, active ? ",T" : ",F");
        return SendPacket(packet.ToArray(), port);
    }

    private static bool SendPacket(byte[] packet, int port)
    {
        if (port is < 1 or > 65535 || packet is null)
            return false;

        try
        {
            using var client = new UdpClient(AddressFamily.InterNetwork);
            return client.Send(packet, packet.Length, new IPEndPoint(IPAddress.Loopback, port)) == packet.Length;
        }
        catch (SocketException)
        {
            return false;
        }
    }

    internal static byte[] BuildPacket(string message, bool notify)
    {
        message = message?.ReplaceLineEndings("\n").Trim();
        if (string.IsNullOrEmpty(message) || message.Length > 144 || message.Contains('\0') ||
            message.Count(character => character == '\n') >= 9)
            return null;

        using var packet = new MemoryStream();
        WriteOscString(packet, "/chatbox/input");
        // OSC booleans are encoded in the type tags without an argument payload.
        WriteOscString(packet, notify ? ",sTT" : ",sTF");
        WriteOscString(packet, message);
        return packet.ToArray();
    }

    private static void WriteOscString(Stream output, string value)
    {
        var bytes = Encoding.UTF8.GetBytes(value);
        output.Write(bytes);
        var padding = 4 - bytes.Length % 4;
        for (var i = 0; i < padding; i++)
            output.WriteByte(0);
    }
}
