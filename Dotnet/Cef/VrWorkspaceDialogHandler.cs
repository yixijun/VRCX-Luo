using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using CefSharp;
using CefSharp.Handler;

namespace VRCX;

internal sealed class VrWorkspaceDialogHandler : DialogHandler
{
    protected override bool OnFileDialog(IWebBrowser chromiumWebBrowser, IBrowser browser, CefFileDialogMode mode,
        string title, string defaultFilePath, IReadOnlyCollection<string> acceptFilters,
        IReadOnlyCollection<string> acceptExtensions, IReadOnlyCollection<string> acceptDescriptions, IFileDialogCallback callback)
    {
        if (!DashboardWorkspaceCapture.Instance.Active) return false;
        _ = Select(mode, title, defaultFilePath, VrWorkspaceFileFilters.Extensions(acceptFilters, acceptExtensions), callback);
        return true;
    }

    private static async Task Select(CefFileDialogMode mode, string title, string defaultFilePath,
        IReadOnlyCollection<string> extensions, IFileDialogCallback callback)
    {
        using (callback)
        {
            try
            {
                var pickerMode = mode switch { CefFileDialogMode.Save => "save", CefFileDialogMode.OpenFolder => "directory", CefFileDialogMode.OpenMultiple => "selectMultiple", _ => "selectSingle" };
                var options = new {
                    title,
                    defaultPath = mode == CefFileDialogMode.Save ? Path.GetDirectoryName(defaultFilePath) ?? "" : defaultFilePath,
                    filename = mode == CefFileDialogMode.Save ? Path.GetFileName(defaultFilePath) : "",
                    filters = new[] { new { extensions } }
                };
                var files = await ChoosePaths(pickerMode, options);
                if (callback.IsDisposed) return;
                if (files is not { Count: > 0 }) { callback.Cancel(); return; }
                if (mode == CefFileDialogMode.Save)
                {
                    var target = GetAvailableSavePath(files[0]);
                    if (target == null) { callback.Cancel(); return; }
                    files[0] = target;
                }
                callback.Continue(files);
            }
            catch (Exception error)
            {
                if (!callback.IsDisposed) callback.Cancel();
                NLog.LogManager.GetCurrentClassLogger().Warn(error, "VR file dialog cancelled or unavailable");
            }
        }
    }

    internal static async Task<string> ChooseDownloadPath(string suggestedFilename)
    {
        var paths = await ChoosePaths("save", new { filename = Path.GetFileName(suggestedFilename) });
        return paths is { Count: > 0 } ? GetAvailableSavePath(paths[0]) : null;
    }

    private static async Task<List<string>> ChoosePaths(string mode, object options)
    {
        var response = await MainForm.Instance.Browser.EvaluateScriptAsPromiseAsync(
            $"return window.chooseVrUploadFiles({JsonSerializer.Serialize(mode)}, {JsonSerializer.Serialize(options)});",
            timeout: TimeSpan.FromMinutes(10));
        return response.Success ? JsonSerializer.Deserialize<List<string>>(JsonSerializer.Serialize(response.Result)) : null;
    }

    private static string GetAvailableSavePath(string target)
    {
        var folder = Path.GetDirectoryName(target);
        if (!Directory.Exists(folder)) return null;
        var name = Path.GetFileNameWithoutExtension(target);
        var extension = Path.GetExtension(target);
        var suffix = 1;
        while (File.Exists(target) || Directory.Exists(target))
            target = Path.Combine(folder, $"{name} ({suffix++}){extension}");
        return target;
    }
}
