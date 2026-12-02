/// <reference types="node" />
/// <reference types="jest" />

declare global {
    const VERSION: string;
    const NIGHTLY: boolean;

    const WINDOWS: boolean;
    const LINUX: boolean;

    interface Window {
        $pinia: any;
        $bridge: any;
        $vr: any;
        $debug: AppDebug;
        __VRCX_WRIST_POINTER_DESKTOP_TEST__?: boolean;
        closeVrWorkspace?: () => void;
        chooseVrUploadFiles?: (
            mode: string,
            options?: any
        ) => Promise<string[]>;
        AppApi: AppApi;
        AppApiVr: AppApiVr;
        WebApi: WebApi;
        VRCXStorage: VRCXStorage;
        SQLite: SQLite;
        LogWatcher: LogWatcher;
        Discord: Discord;
        AssetBundleManager: AssetBundleManager;
        webApiService: webApiService;
        request: any;
        utils: any;
        dayjs: any;
        configRepository: any;
        database: any;
        gameLogService: any;
        crypto: any;
        sqliteService: any;
        interopApi: {
            callDotNetMethod: (
                className: any,
                methodName: any,
                args: any
            ) => Promise<any>;
        };
        electron: {
            protectLocalSecret: (value: string) => Promise<string>;
            unprotectLocalSecret: (value: string) => Promise<string>;
            setVrWorkspaceCapture: (enabled: boolean) => Promise<boolean>;
            sendVrWorkspaceInput: (input: any) => Promise<boolean>;
            getArch: () => Promise<string>;
            setThemeSource: (
                source: 'system' | 'dark' | 'light'
            ) => Promise<void>;
            onSystemThemeChanged: (
                callback: (event: any, isDark: boolean) => void
            ) => () => void;
            onBrowserBlur: (callback: (event: any) => void) => () => void;
            getClipboardText: () => Promise<string>;
            getNoUpdater: () => Promise<boolean>;
            setTrayIconNotification: (notify: boolean) => Promise<void>;
            updateTrayNotifications: (snapshot: any) => Promise<void>;
            onTrayNotificationAction: (
                callback: (payload: any) => void
            ) => () => void;
            setDesktopNotificationsEnabled: (enabled: boolean) => Promise<void>;
            setTraySilentMode: (
                enabled: boolean,
                silentUntil?: number | null
            ) => Promise<void>;
            setVSleepMode: (enabled: boolean) => Promise<void>;
            onDesktopNotificationsUpdated: (
                callback: (enabled: boolean) => void
            ) => () => void;
            onTraySilentModeUpdated: (
                callback: (enabled: boolean) => void
            ) => () => void;
            onVSleepModeUpdated: (
                callback: (enabled: boolean) => void
            ) => () => void;
            openFileDialog: (
                filters?: Array<{ name: string; extensions: string[] }>
            ) => Promise<string>;
            openDirectoryDialog: () => Promise<string>;
            desktopNotification: (
                displayName: string,
                body?: string,
                image?: string,
                silent?: boolean
            ) => Promise<void>;
            onWindowPositionChanged: (
                Function: (
                    event: any,
                    position: { x: number; y: number }
                ) => void
            ) => () => void;
            onWindowSizeChanged: (
                Function: (
                    event: any,
                    size: { width: number; height: number }
                ) => void
            ) => () => void;
            onWindowStateChange: (
                Function: (event: any, state: { windowState: any }) => void
            ) => () => void;
            onBrowserFocus: (Function: (event: any) => void) => () => void;
            restartApp: () => Promise<void>;
            getOverlayWindow: () => Promise<boolean>;
            updateVr: (
                active: bool,
                hmdOverlay: bool,
                wristOverlay: bool,
                menuButton: bool,
                overlayHand: int
            ) => Promise<void>;
            ipcRenderer: {
                on(
                    channel: String,
                    func: (...args: unknown[]) => void
                ): (() => void) | undefined;
            };
        };
    }

    interface AppDebug {
        debug: boolean;
        debugWebSocket: boolean;
        debugUserDiff: boolean;
        debugPhotonLogging: boolean;
        debugGameLog: boolean;
        debugWebRequests: boolean;
        debugFriendState: boolean;
        debugRecompute: boolean;
        debugIPC: boolean;
        debugVrcPlus: boolean;
        errorNoty: any;
        dontLogMeOut: boolean;
        endpointDomain: string;
        endpointDomainVrchat: string;
        websocketDomain: string;
        websocketDomainVrchat: string;
    }

    const CefSharp: {
        PostMessage: (message: any) => void;
        BindObjectAsync: (...args: string[]) => Promise<any>;
        BindObject: (name: string) => any;
        ExecuteScriptAsync: (script: string) => Promise<any>;
        ExecuteScript: (script: string) => any;
        RemoveObjectFromCache?: (name: string) => void;
        DeleteBoundObject?: (name: string) => void;
    };

    const VRCXStorage: {
        Get(key: string): Promise<string>;
        Set(key: string, value: string): Promise<void>;
        Remove(key: string): Promise<void>;
        GetAll(): Promise<string>;
        Flush(): Promise<void>;
        Save(): Promise<void>;
        Load(): Promise<void>;
        GetArray(key: string): Promise<any[]>;
        SetArray(key: string, value: any[]): Promise<void>;
        GetObject(key: string): Promise<object>;
        SetObject(key: string, value: object): Promise<void>;
    };

    const SQLite: {
        OpenAccount: (userId: string, endpoint: string) => Promise<string>;
        MigrateAccount: (scope: string, primary?: boolean) => Promise<void>;
        GetLegacyBackupPath: () => Promise<string>;
        BackupAccountDatabase(scope: string, name: string): Promise<string>;
        GetAccountArchiveDirectory(): Promise<string>;
        ListAccountDatabaseBackups(scope: string): Promise<string>;
        RunAutomaticAccountDatabaseBackup(scope: string): Promise<string | null>;
        Execute: (sql: string, args?: object | null, scope?: string) => Promise<any[]>;
        ExecuteJson: (sql: string, args?: object | null, scope?: string) => Promise<string>;
        ExecuteNonQuery: (sql: string, args?: object | null, scope?: string) => Promise<number>;
        ExecuteInsert: (sql: string, args?: object | null, scope?: string) => Promise<number>;
    };

    const LogWatcher: {
        GetCurrentGameMode(): Promise<'vr' | 'desktop' | ''>;
        GetCurrentRoomLog(userId: string): Promise<string>;
        GetCurrentRoomState(userId: string): Promise<string>;
        SetDateTill(date: string): Promise<void>;
        StopRecording(): Promise<void>;
        GetLogLines(): Array<any>;
        Reset(): Promise<void>;
    };

    const Discord: {
        SetAssets(
            details: string,
            state: string,
            detailsUrl: string,
            bigIcon: string,
            bigIconText: string,
            smallIcon: string,
            smallIconText: string,
            startTime: number,
            endTime: number,
            partyId: string,
            partySize: number,
            partyMaxSize: number,
            buttonText: string,
            buttonUrl: string,
            appId: string,
            activityType: number,
            statusDisplayType: number
        ): Promise<void>;
        SetActive(active: boolean): Promise<boolean>;
    };

    const AppApi: {
        GetGameProcessStartTime(): Promise<number>;
        OpenSteamStorePage(appId: number): Promise<void>;
        ProtectLocalSecret(value: string): Promise<string>;
        UnprotectLocalSecret(value: string): Promise<string>;
        // Basic App Functions
        ShowDevTools(): Promise<void>;
        SetVR(
            active: boolean,
            hmdOverlay: boolean,
            wristOverlay: boolean,
            menuButton: boolean,
            overlayHand: number
        ): Promise<void>;
        SetZoom(zoomLevel: number): Promise<void>;
        GetZoom(): Promise<number>;
        DesktopNotification(
            boldText: string,
            text?: string,
            image?: string,
            silent?: boolean
        ): Promise<void>;
        RestartApplication(isUpgrade: boolean): Promise<void>;
        CheckForUpdateExe(): Promise<boolean>;
        ExecuteVrOverlayFunction(key: string, json: string): Promise<void>;
        GetDashboardActions(): Promise<string[]>;
        SetVrWorkspaceCapture(enabled: boolean): Promise<boolean>;
        SendVrWorkspaceInput(json: string): Promise<boolean>;
        ListVrWorkspaceDirectory(path: string, offset: number): Promise<string>;
        FocusWindow(): Promise<void>;
        ChangeTheme(value: number): Promise<void>;
        DoFunny(): Promise<void>;
        GetClipboard(): Promise<string>;
        SetStartup(enabled: boolean): Promise<void>;
        CopyImageToClipboard(path: string): Promise<void>;
        FlashWindow(): Promise<void>;
        SetUserAgent(): Promise<void>;
        SetTrayIconNotification(notify: boolean): Promise<void>;
        OpenCalendarFile(icsContent: string): Promise<void>;
        RestartAsAdministrator(): Promise<boolean>;
        GetMemoryCleanupSnapshot(): Promise<string>;
        CleanupMemory(deep: boolean): Promise<string>;
        HandleClosePromptChoice(
            action: 'tray' | 'exit',
            dontAskAgain: boolean
        ): Promise<void>;

        // Common Functions
        GetColourFromUserID(userId: string): Promise<number>;
        OpenLink(url: string): Promise<void>;
        OpenDiscordProfile(discordId: string): Promise<void>;
        GetLaunchCommand(): Promise<string>;
        IPCAnnounceStart(): Promise<void>;
        SendIpc(type: string, data: string): Promise<void>;
        CustomCss(): Promise<string>;
        CustomScript(): Promise<string>;
        CurrentCulture(): Promise<string>;
        CurrentLanguage(): Promise<string>;
        GetVersion(): Promise<string>;
        VrcClosedGracefully(): Promise<boolean>;
        GetColourBulk(userIds: string[]): Promise<Record<string, number>>;
        SetAppLauncherSettings(
            enabled: boolean,
            killOnExit: boolean,
            runProcessOnce: boolean
        ): Promise<void>;
        GetFileBase64(path: string): Promise<string | null>;
        TryOpenInstanceInVrc(launchUrl: string): Promise<boolean>;

        // Image Upload (Cef Only)
        MD5File(blob: string): Promise<string>;
        SignFile(blob: string): Promise<string>;
        FileLength(blob: string): Promise<string>;

        // Folders
        GetVRChatAppDataLocation(): Promise<string>;
        GetVRChatPhotosLocation(): Promise<string>;
        GetUGCPhotoLocation(path?: string): Promise<string>;
        GetVRChatScreenshotsLocation(): Promise<string>;
        GetVRChatCacheLocation(): Promise<string>;
        OpenVrcxAppDataFolder(): Promise<boolean>;
        OpenVrcAppDataFolder(): Promise<boolean>;
        OpenVrcPhotosFolder(): Promise<boolean>;
        OpenUGCPhotosFolder(ugcPath?: string): Promise<boolean>;
        OpenVrcScreenshotsFolder(): Promise<boolean>;
        OpenCrashVrcCrashDumps(): Promise<boolean>;
        OpenShortcutFolder(): Promise<void>;
        OpenFolderAndSelectItem(
            path: string,
            isFolder?: boolean
        ): Promise<void>;
        OpenFolderSelectorDialog(defaultPath?: string): Promise<string>;
        OpenFileSelectorDialog(
            defaultPath?: string,
            defaultExt?: string,
            defaultFilter?: string
        ): Promise<string>;

        // Game Handler
        OnProcessStateChanged(monitoredProcess: any): Promise<void>;
        CheckGameRunning(): Promise<void>;
        IsGameRunning(): Promise<boolean>;
        IsSteamVRRunning(): Promise<boolean>;
        StartSteamVR(): Promise<boolean>;
        QuitGame(): Promise<number>;
        StartGame(arguments: string): Promise<boolean>;
        StartGameFromPath(path: string, arguments: string): Promise<boolean>;

        // Registry
        GetVRChatRegistryKey(key: string): Promise<any>;
        GetVRChatRegistryKeyString(key: string): Promise<string>;
        SetVRChatRegistryKey(
            key: string,
            value: any,
            typeInt: number
        ): Promise<boolean>;
        GetVRChatRegistry(): Promise<Record<string, Record<string, any>>>;
        SetVRChatRegistry(json: string): Promise<void>;
        HasVRChatRegistryFolder(): Promise<boolean>;
        DeleteVRChatRegistryFolder(): Promise<void>;
        ReadVrcRegJsonFile(filepath: string): Promise<string>;
        GetVRChatRegistryJson: () => Promise<string>;

        // Image Functions
        PopulateImageHosts(json: string): Promise<void>;
        GetImage(url: string, fileId: string, version: string): Promise<string>;
        ResizeImageToFitLimits(base64data: string): Promise<string>;
        CropAllPrints(ugcFolderPath: string): Promise<void>;
        CropPrintImage(path: string): Promise<boolean>;
        SavePrintToFile(
            url: string,
            ugcFolderPath: string,
            monthFolder: string,
            fileName: string
        ): Promise<string>;
        SaveStickerToFile(
            url: string,
            ugcFolderPath: string,
            monthFolder: string,
            fileName: string
        ): Promise<string>;
        SaveEmojiToFile(
            url: string,
            ugcFolderPath: string,
            monthFolder: string,
            fileName: string
        ): Promise<string>;

        // Screenshot
        AddScreenshotMetadata(
            path: string,
            metadataString: string,
            worldId: string,
            changeFilename?: boolean
        ): Promise<string>;
        GetExtraScreenshotData(
            path: string,
            carouselCache: boolean
        ): Promise<string>;
        GetScreenshotMetadata(path: string): Promise<string>;
        ListScreenshotAlbum(): Promise<string>;
        GetScreenshotAlbumDates(photoIdsJson: string): Promise<string>;
        GetScreenshotAlbumFavorites(): Promise<string>;
        SetScreenshotAlbumFavorite(photoId: string, starred: boolean): Promise<void>;
        RelinkScreenshotAlbumFavorite(oldId: string, candidateId: string): Promise<void>;
        GetScreenshotAlbumPreview(
            photoId: string,
            enlarged: boolean
        ): Promise<string>;
        GetScreenshotAlbumDisplay(
            photoId: string,
            enlarged: boolean
        ): Promise<string>;
        ExportScreenshotAlbum(
            photoIdsJson: string,
            destination: string
        ): Promise<string>;
        ExportScreenshotAlbumZip(photoIdsJson: string, destination: string, jobId: string): Promise<string>;
        GetScreenshotAlbumZipProgress(jobId: string): Promise<number>;
        SendVrchatChatbox(message: string, port: number, notify: boolean): Promise<boolean>;
        OpenSocialAnalysisSnapshot(snapshot: string): Promise<string>;
        StartSocialAnalysisMcp(): Promise<string>;
        PollSocialAnalysisMcp(pipe: string): Promise<string>;
        ReplySocialAnalysisMcp(pipe: string, id: string, data: string): Promise<void>;
        StopSocialAnalysisMcp(pipe: string): Promise<void>;
        QuerySocialAnalysisSnapshot(id: string, sql: string): Promise<string>;
        CloseSocialAnalysisSnapshot(id: string): Promise<void>;
        SendSocialAnalysisRequest(id: string, endpoint: string, provider: string, key: string, body: string, local: boolean): Promise<string>;
        CancelSocialAnalysisRequest(id: string): Promise<void>;
        SetDesktopChatboxHotkey?(
            enabled: boolean,
            translationAvailable: boolean,
            language: string,
            palette: string,
            key: number,
            modifiers: number,
            autoSize: boolean,
            sendKey: number,
            sendModifiers: number,
            sendTranslation?: boolean,
            showPreview?: boolean,
            oscPort?: number
        ): Promise<boolean>;
        SetDesktopFriendsSidebarWindow?(
            enabled: boolean,
            autoHide: boolean,
            side?: '' | 'left' | 'right',
            title?: string
        ): Promise<boolean>;
        SetDesktopFriendsSidebarPresentation?(keepOpen: boolean, animate: boolean): Promise<void>;
        BeginDesktopFriendsSidebarDrag?(edge: 'move' | 'left' | 'right'): Promise<void>;
        GetChatboxDeviceInfo(): Promise<string>;
        FindScreenshotsBySearch(
            searchQuery: string,
            searchType?: number
        ): Promise<string>;
        GetLastScreenshot(): Promise<string>;
        DeleteScreenshotMetadata(path: string): Promise<boolean>;
        DeleteAllScreenshotMetadata(): Promise<void>;

        // Moderations
        GetVRChatModerations(
            currentUserId: string
        ): Promise<Record<string, number> | null>;
        GetVRChatUserModeration(
            currentUserId: string,
            userId: string
        ): Promise<number>;
        SetVRChatUserModeration(
            currentUserId: string,
            userId: string,
            type: number
        ): Promise<boolean>;

        // VRC Config
        ReadConfigFile(): Promise<string>;
        ReadConfigFileSafe(): Promise<string>;
        WriteConfigFile(json: string): Promise<void>;

        // Update
        DownloadUpdate(
            fileUrl: string,
            hashString: string,
            downloadSize: number
        ): Promise<void>;
        CancelUpdate(): Promise<void>;
        CheckUpdateProgress(): Promise<number>;

        // Notifications
        UpdateTrayNotifications(json: string): Promise<void>;
        XSNotification(
            title: string,
            content: string,
            timeout: number,
            opacity: number,
            image?: string
        ): Promise<void>;
        OVRTNotification(
            hudNotification: boolean,
            wristNotification: boolean,
            title: string,
            body: string,
            timeout: number,
            opacity: number,
            image?: string
        ): Promise<void>;
    };

    const AppApiVr: {
        Init(): Promise<void>;
        VrInit(): Promise<void>;
        SubmitDashboardAction(json: string): Promise<boolean>;
        ToggleSystemMonitor(enabled: boolean): Promise<void>;
        CpuUsage(): Promise<number>;
        GetVRDevices(): Promise<string[][]>;
        GetUptime(): Promise<number>;
        CurrentCulture(): Promise<string>;
        CustomVrScript(): Promise<string>;
        GetExecuteVrOverlayFunctionQueue(): Promise<Map<string, string>>;
    };

    const WebApi: {
        ClearCookies(): Promise<void>;
        GetCookies(): Promise<string>;
        SetCookies(cookie: string): Promise<void>;
        Execute(options: any): Promise<{ Item1: number; Item2: string }>;
        ExecuteJson(requestJson: string): Promise<string>;
        CreateSecondaryClient(accountId: string): Promise<void>;
        DestroySecondaryClient(accountId: string): Promise<void>;
        GetSecondaryCookies(accountId: string): Promise<string>;
        SetSecondaryCookies(accountId: string, cookies: string): Promise<void>;
        ExecuteAsJson(accountId: string, requestJson: string): Promise<string>;
        ExecuteAs(
            accountId: string,
            options: any
        ): Promise<{ Item1: number; Item2: string }>;
    };

    const AssetBundleManager: {
        SweepCache(): Promise<string>;
        GetCacheSize(): Promise<number>;
        GetVRChatCacheFullLocation(
            fileId: string,
            fileVersion: number,
            variant: string,
            variantVersion: number
        ): Promise<string>;
        CheckVRChatCache(
            fileId: string,
            fileVersion: number,
            variant: string,
            variantVersion: number
        ): Promise<{ Item1: number; Item2: boolean; Item3: string }>;
        DeleteCache(
            fileId: string,
            fileVersion: number,
            variant: string,
            variantVersion: number
        ): Promise<void>;
        DeleteAllCache: () => Promise<void>;
    };

    const webApiService: {
        clearCookies(): Promise<void>;
        getCookies(): Promise<string>;
        setCookies(cookie: string): Promise<void>;
        execute(options: {
            url: string;
            method?: string;
            uploadFilePUT?: boolean;
            fileData?: string;
            fileMIME?: string;
            fileMD5?: string;
            headers?: Record<string, string>;
            data?: any;
        }): Promise<{ status: number; data: string }>;
    };
}

export {};
