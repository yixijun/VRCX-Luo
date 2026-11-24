using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Text.Json;
using System.Windows.Forms;

namespace VRCX;

internal sealed record DesktopChatboxPalette(
    Color Surface, Color Foreground, Color Input, Color Border, Color InputBorder, Color Ring,
    Color Muted, Color Destructive, Color Primary, Color PrimaryForeground, Color Secondary,
    Color SecondaryForeground, Color Hover)
{
    internal static DesktopChatboxPalette FromJson(string json)
    {
        if (SystemInformation.HighContrast)
            return new(SystemColors.Window, SystemColors.WindowText, SystemColors.Window, SystemColors.WindowText,
                SystemColors.WindowText, SystemColors.Highlight, SystemColors.WindowText, SystemColors.WindowText,
                SystemColors.Highlight, SystemColors.HighlightText, SystemColors.Control, SystemColors.ControlText,
                SystemColors.ControlDark);

        Dictionary<string, string> values = null;
        if (!string.IsNullOrEmpty(json) && json.Length <= 2048)
        {
            try
            {
                values = JsonSerializer.Deserialize<Dictionary<string, string>>(json);
            }
            catch (JsonException)
            {
                // Keep the native theme fallback if the renderer is still loading.
            }
        }

        var dark = WinformThemer.GetGlobalTheme() > 0;
        var surface = dark ? 0x262626 : 0xffffff;
        var foreground = dark ? 0xfafafa : 0x0a0a0a;
        var border = dark ? 0x404040 : 0xe5e5e5;
        var secondary = dark ? 0x404040 : 0xf5f5f5;
        Color Read(string key, int fallback)
        {
            if (values?.TryGetValue(key, out var hex) == true && hex is { Length: 7 } && hex[0] == '#' &&
                int.TryParse(hex.AsSpan(1), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out var rgb))
                return Color.FromArgb(unchecked((int)0xff000000) | rgb);
            return Color.FromArgb(unchecked((int)0xff000000) | fallback);
        }

        return new(Read("surface", surface), Read("foreground", foreground),
            Read("input", dark ? 0x171717 : 0xffffff), Read("border", border), Read("inputBorder", border),
            Read("ring", dark ? 0x737373 : 0xa3a3a3), Read("muted", dark ? 0xa3a3a3 : 0x737373),
            Read("destructive", dark ? 0xff6467 : 0xe7000b), Read("primary", dark ? 0xe5e5e5 : 0x171717),
            Read("primaryForeground", dark ? 0x171717 : 0xfafafa), Read("secondary", secondary),
            Read("secondaryForeground", foreground), Read("hover", secondary));
    }
}
