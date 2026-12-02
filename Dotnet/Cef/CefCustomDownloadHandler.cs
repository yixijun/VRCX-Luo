using CefSharp;
using System;
using System.Threading.Tasks;

namespace VRCX
{
    public class CustomDownloadHandler : IDownloadHandler
    {
        public bool CanDownload(IWebBrowser chromiumWebBrowser, IBrowser browser, string url, string requestMethod)
        {
            return true;
        }

        public bool OnBeforeDownload(IWebBrowser chromiumWebBrowser, IBrowser browser, DownloadItem downloadItem, IBeforeDownloadCallback callback)
        {
            if (callback.IsDisposed)
                return true;

            if (DashboardWorkspaceCapture.Instance.Active)
            {
                _ = SaveInVrWorkspace(downloadItem.SuggestedFileName, callback);
                return true;
            }

            using (callback)
            {
                callback.Continue(
                    downloadItem.SuggestedFileName,
                    showDialog: true
                );
            }

            return true;
        }

        private static async Task SaveInVrWorkspace(string suggestedFilename, IBeforeDownloadCallback callback)
        {
            using (callback)
            {
                try
                {
                    var path = await VrWorkspaceDialogHandler.ChooseDownloadPath(suggestedFilename);
                    if (!callback.IsDisposed && path != null) callback.Continue(path, showDialog: false);
                }
                catch (Exception error)
                {
                    NLog.LogManager.GetCurrentClassLogger().Warn(error, "VR download selection failed");
                }
            }
        }

        public void OnDownloadUpdated(IWebBrowser chromiumWebBrowser, IBrowser browser, DownloadItem downloadItem, IDownloadItemCallback callback)
        {
        }
    }
}
