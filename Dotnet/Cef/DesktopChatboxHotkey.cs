using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;
using CefSharp;

namespace VRCX;

internal sealed class DesktopChatboxHotkey(MainForm owner) : IDisposable
{
    private const int HotkeyMessage = 0x0312;
    private const int HotkeyId = 0x5659;
    private const uint ForegroundEvent = 0x0003;
    private const uint NoRepeat = 0x4000;
    private readonly IntPtr ownerHandle = owner.Handle;
    private ForegroundChanged foregroundChanged;
    private IntPtr foregroundHook;
    private bool registered;
    private bool canTranslate;
    private bool savedSendTranslation;
    private bool? latestSendTranslation;
    private bool savedShowPreview;
    private bool? latestShowPreview;
    private bool autoSize;
    private bool composerActive;
    private int oscPort;
    private int typingPort;
    private int key;
    private int modifiers;
    private Keys sendShortcut;
    private string language;
    private DesktopChatboxPalette palette;
    private DesktopChatboxWindow composer;

    // A new composer can open before the renderer has finished saving the latest click.
    private bool PreferredSendTranslation => latestSendTranslation ?? savedSendTranslation;
    private bool PreferredShowPreview => latestShowPreview ?? savedShowPreview;

    internal bool Configure(
        bool enabled, bool translationAvailable, string appLanguage, string paletteJson,
        int virtualKey, int modifierKeys, bool resizeToText, int sendKey, int sendModifiers,
        bool sendTranslation, bool showPreview, int chatboxPort)
    {
        if (!enabled)
        {
            Dispose();
            return true;
        }

        if (!ValidShortcut(virtualKey, modifierKeys) || !ValidShortcut(sendKey, sendModifiers, forSend: true))
            return false;
        if (key != virtualKey || modifiers != modifierKeys)
            Unregister();
        key = virtualKey;
        modifiers = modifierKeys;
        sendShortcut = (Keys)sendKey |
            ((sendModifiers & 1) != 0 ? Keys.Alt : Keys.None) |
            ((sendModifiers & 2) != 0 ? Keys.Control : Keys.None) |
            ((sendModifiers & 4) != 0 ? Keys.Shift : Keys.None);
        autoSize = resizeToText;
        canTranslate = translationAvailable;
        savedSendTranslation = sendTranslation;
        savedShowPreview = showPreview;
        language = appLanguage;
        palette = DesktopChatboxPalette.FromJson(paletteJson);
        oscPort = chatboxPort;
        UpdateTypingIndicator();
        composer?.ApplyOptions(palette, canTranslate, autoSize, sendShortcut, PreferredSendTranslation, PreferredShowPreview);
        if (foregroundHook != IntPtr.Zero)
            return UpdateRegistration();

        foregroundChanged = (_, _, _, _, _, _, _) => UpdateRegistration();
        // Observe foreground changes out of process. Only the single chatbox shortcut is registered.
        foregroundHook = SetWinEventHook(ForegroundEvent, ForegroundEvent, IntPtr.Zero, foregroundChanged, 0, 0, 0);
        if (foregroundHook == IntPtr.Zero)
        {
            foregroundChanged = null;
            return false;
        }

        return UpdateRegistration();
    }

    internal static bool ValidShortcut(int virtualKey, int modifierKeys, bool forSend = false)
    {
        var alphaNumeric = virtualKey is (>= 48 and <= 57) or (>= 65 and <= 90);
        var functionKey = virtualKey is >= 112 and <= 122;
        var validKey = forSend
            ? virtualKey == 13 || functionKey || (alphaNumeric && (modifierKeys & 3) != 0)
            : alphaNumeric || functionKey;
        return validKey && modifierKeys is >= 0 and <= 7 &&
            (virtualKey != 115 || (modifierKeys & 1) == 0);
    }

    private bool UpdateRegistration()
    {
        if (foregroundHook == IntPtr.Zero)
            return false;
        var shouldRegister = IsVrchatMainWindow(GetForegroundWindow());
        if (shouldRegister && !registered)
            registered = RegisterHotKey(ownerHandle, HotkeyId, NoRepeat | (uint)modifiers, (uint)key);
        else if (!shouldRegister)
            Unregister();
        return !shouldRegister || registered;
    }

    internal bool HandleMessage(Message message)
    {
        if (message.Msg != HotkeyMessage || message.WParam.ToInt64() != HotkeyId)
            return false;

        var gameWindow = GetForegroundWindow();
        var pressed = message.LParam.ToInt64();
        if (!registered || ((pressed >> 16) & 0xffff) != key || (pressed & 7) != modifiers ||
            !IsVrchatMainWindow(gameWindow) ||
            owner.Browser?.CanExecuteJavascriptInMainFrame != true || owner.Browser.IsLoading)
            return true;

        Unregister();
        if (composer is not null)
        {
            composer.ShowForGame();
            return true;
        }

        var window = new DesktopChatboxWindow(
            language,
            canTranslate,
            RunInRenderer,
            Screen.FromHandle(gameWindow).WorkingArea,
            palette,
            autoSize,
            sendShortcut,
            PreferredSendTranslation,
            RememberSendTranslation,
            PreferredShowPreview,
            RememberShowPreview);
        composer = window;
        window.Activated += (_, _) => SetComposerActive(true);
        window.Deactivate += (_, _) => SetComposerActive(false);
        var returnToGame = false;
        window.FormClosing += (_, _) => returnToGame = GetForegroundWindow() == window.Handle;
        window.FormClosed += (_, _) =>
        {
            SetComposerActive(false);
            composer = null;
            if (foregroundHook == IntPtr.Zero)
                return;
            if (returnToGame && IsVrchatMainWindow(gameWindow))
                SetForegroundWindow(gameWindow);
            UpdateRegistration();
        };
        window.ShowForGame();
        return true;
    }

    private void SetComposerActive(bool active)
    {
        composerActive = active;
        UpdateTypingIndicator();
    }

    private void UpdateTypingIndicator()
    {
        var nextPort = composerActive && oscPort is >= 1 and <= 65535 ? oscPort : 0;
        if (nextPort == typingPort)
            return;

        if (typingPort != 0)
            VrchatChatbox.SendTyping(false, typingPort);
        typingPort = nextPort != 0 && VrchatChatbox.SendTyping(true, nextPort) ? nextPort : 0;
    }

    private void RememberSendTranslation(bool value)
    {
        latestSendTranslation = value;
        _ = RememberPreferenceAsync("set-send-translation", value);
    }

    private void RememberShowPreview(bool value)
    {
        latestShowPreview = value;
        _ = RememberPreferenceAsync("set-show-preview", value);
    }

    private async Task RememberPreferenceAsync(string operation, bool value)
    {
        try
        {
            await RunInRenderer(operation, value ? "true" : "false");
        }
        catch
        {
            // The renderer may be closing. Keep the choice for this session.
        }
    }

    private async Task<string> RunInRenderer(string operation, string text)
    {
        if (owner.Browser?.CanExecuteJavascriptInMainFrame != true || owner.Browser.IsLoading)
            return null;

        var arguments = $"{JsonSerializer.Serialize(operation)}, {JsonSerializer.Serialize(text)}";
        var response = await owner.Browser.EvaluateScriptAsPromiseAsync(
            $"return window.$bridge?.runDesktopChatbox({arguments});", timeout: TimeSpan.FromSeconds(30));
        return response.Success ? response.Result as string : null;
    }

    private static bool IsVrchatMainWindow(IntPtr window)
    {
        if (window == IntPtr.Zero || WinApi.GetWindowThreadProcessId(window, out var processId) == 0)
            return false;
        try
        {
            using var process = Process.GetProcessById((int)processId);
            return process.ProcessName.Equals("VRChat", StringComparison.OrdinalIgnoreCase) &&
                   process.MainWindowHandle == window;
        }
        catch (Exception error) when (error is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            return false;
        }
    }

    private void Unregister()
    {
        if (!registered)
            return;
        UnregisterHotKey(ownerHandle, HotkeyId);
        registered = false;
    }

    public void Dispose()
    {
        SetComposerActive(false);
        Unregister();
        if (foregroundHook != IntPtr.Zero)
        {
            UnhookWinEvent(foregroundHook);
            foregroundHook = IntPtr.Zero;
            foregroundChanged = null;
        }
        composer?.Close();
    }

    private delegate void ForegroundChanged(IntPtr hook, uint eventType, IntPtr window, int objectId, int childId, uint eventThread, uint eventTime);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);

    [DllImport("user32.dll")]
    private static extern bool UnregisterHotKey(IntPtr window, int id);

    [DllImport("user32.dll")]
    private static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr module, ForegroundChanged callback, uint processId, uint threadId, uint flags);

    [DllImport("user32.dll")]
    private static extern bool UnhookWinEvent(IntPtr hook);
}
