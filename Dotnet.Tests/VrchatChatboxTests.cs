using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace VRCX.Tests;

public class VrchatChatboxTests
{
    [Theory]
    [InlineData(false, ",sTF")]
    [InlineData(true, ",sTT")]
    public async Task SendsPaddedUtf8ChatboxMessageOnLoopback(bool notify, string typeTag)
    {
        using var receiver = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        var port = ((IPEndPoint)receiver.Client.LocalEndPoint).Port;
        using var timeout = new CancellationTokenSource(3000);

        Assert.True(VrchatChatbox.Send(" 你好\r\nVR🙂 ", port, notify));
        var datagram = await receiver.ReceiveAsync(timeout.Token);

        var expected = $"/chatbox/input\0\0{typeTag}\0\0\0\0你好\nVR🙂\0\0\0";
        Assert.Equal(Encoding.UTF8.GetBytes(expected), datagram.Buffer);
        Assert.Equal(IPAddress.Loopback, datagram.RemoteEndPoint.Address);
    }

    [Theory]
    [InlineData(true, ",T")]
    [InlineData(false, ",F")]
    public async Task SendsTypingStateAsAnOscBooleanWithoutText(bool active, string typeTag)
    {
        using var receiver = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        var port = ((IPEndPoint)receiver.Client.LocalEndPoint).Port;
        using var timeout = new CancellationTokenSource(3000);

        Assert.True(VrchatChatbox.SendTyping(active, port));
        var datagram = await receiver.ReceiveAsync(timeout.Token);

        Assert.Equal(Encoding.ASCII.GetBytes($"/chatbox/typing\0{typeTag}\0\0"), datagram.Buffer);
        Assert.Equal(IPAddress.Loopback, datagram.RemoteEndPoint.Address);
    }

    [Fact]
    public void RejectsInvalidMessagesBeforeSending()
    {
        Assert.Null(VrchatChatbox.BuildPacket("   ", false));
        Assert.Null(VrchatChatbox.BuildPacket("bad\0message", false));
        Assert.Null(VrchatChatbox.BuildPacket(new string('中', 145), false));
        Assert.NotNull(VrchatChatbox.BuildPacket(new string('中', 144), false));
        Assert.Null(VrchatChatbox.BuildPacket("a\nb\nc\nd\ne\nf\ng\nh\ni\nj", false));
        Assert.False(VrchatChatbox.Send("hello", 65536, false));
        Assert.False(VrchatChatbox.SendTyping(true, 0));
    }
}
