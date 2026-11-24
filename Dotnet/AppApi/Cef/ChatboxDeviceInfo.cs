using System;
using System.Collections.Generic;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Security;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.Win32;
using Silk.NET.Core.Native;
using Silk.NET.DXGI;

namespace VRCX;

public partial class AppApiCef
{
    public override Task<string> GetChatboxDeviceInfo() => Task.Run(ChatboxDeviceInfo.Read);
}

internal static class ChatboxDeviceInfo
{
    private static readonly Lazy<string> CpuName = new(ReadCpuName);

    private readonly record struct GraphicsAdapter(string Name, string CounterId, ulong DedicatedBytes);

    internal static string Read()
    {
        var cpuLoad = ReadCounters("Win32_PerfFormattedData_PerfOS_Processor", "PercentProcessorTime", "Name = '_Total'")
            .FirstOrDefault().Value;
        var adapter = FindGraphicsAdapter();
        var gpuLoad = adapter is { } gpu ? ReadGpuLoad(gpu.CounterId) : null;
        ulong? vramTotal = adapter is { DedicatedBytes: > 0 } dedicated ? dedicated.DedicatedBytes : null;
        ulong? vramUsed = vramTotal.HasValue && adapter is { } vramAdapter
            ? ReadCounters("Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory", "DedicatedUsage",
                $"Name = '{vramAdapter.CounterId}_phys_0'").FirstOrDefault().Value
            : null;
        var memory = new MemoryStatus { Length = (uint)Marshal.SizeOf<MemoryStatus>() };
        var ramAvailable = GlobalMemoryStatusEx(ref memory) && memory.TotalPhysical > 0;

        return JsonSerializer.Serialize(new
        {
            cpuName = CpuName.Value,
            cpuLoad,
            gpuName = adapter?.Name,
            gpuLoad,
            vramTotal,
            vramUsed,
            ramTotal = ramAvailable ? memory.TotalPhysical : (ulong?)null,
            ramUsed = ramAvailable ? memory.TotalPhysical - Math.Min(memory.TotalPhysical, memory.AvailablePhysical) : (ulong?)null
        });
    }

    private static string ReadCpuName()
    {
        try
        {
            return Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\CentralProcessor\0",
                "ProcessorNameString", null) as string;
        }
        catch (Exception error) when (error is SecurityException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    private static unsafe GraphicsAdapter? FindGraphicsAdapter()
    {
        using var dxgi = DXGI.GetApi(null);
        if (dxgi.CreateDXGIFactory1<IDXGIFactory1>(out var factoryPointer) < 0)
            return null;
        using var adapterFactory = factoryPointer;
        GraphicsAdapter? best = null;

        for (uint index = 0; ; index++)
        {
            ComPtr<IDXGIAdapter1> pointer = default;
            if (adapterFactory.EnumAdapters1(index, ref pointer) < 0)
                break;
            using var adapter = pointer;
            AdapterDesc1 info = default;
            if (adapter.GetDesc1(ref info) < 0 || (info.Flags & (uint)AdapterFlag.Software) != 0)
                continue;

            var dedicated = (ulong)info.DedicatedVideoMemory;
            if (best is { } current && dedicated <= current.DedicatedBytes)
                continue;

            var name = new string(info.Description).Trim();
            var luid = $"luid_0x{unchecked((uint)info.AdapterLuid.High):x8}_0x{info.AdapterLuid.Low:x8}";
            if (!string.IsNullOrEmpty(name)) best = new GraphicsAdapter(name, luid, dedicated);
        }
        return best;
    }

    private static double? ReadGpuLoad(string id)
    {
        var samples = ReadCounters("Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine", "UtilizationPercentage",
            $"Name LIKE '%{id}%'");
        var engines = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        foreach (var (name, value) in samples)
        {
            var offset = name.IndexOf(id, StringComparison.OrdinalIgnoreCase);
            if (offset < 0 || !value.HasValue) continue;
            var engine = name[offset..];
            engines[engine] = engines.GetValueOrDefault(engine) + value.Value;
        }
        // Report the busiest engine across processes for this adapter.
        return engines.Count > 0 ? Math.Min(100, engines.Values.Max()) : null;
    }

    private static List<(string Name, ulong? Value)> ReadCounters(string provider, string property, string condition)
    {
        var result = new List<(string, ulong?)>();
        try
        {
            using var query = new ManagementObjectSearcher($"SELECT Name, {property} FROM {provider} WHERE {condition}");
            query.Options.Timeout = TimeSpan.FromSeconds(2);
            using var rows = query.Get();
            foreach (ManagementObject row in rows)
            {
                using (row)
                {
                    if (row["Name"] is not string name || row[property] is not object value) continue;
                    result.Add((name, Convert.ToUInt64(value)));
                }
            }
        }
        catch (Exception error) when (error is ManagementException or COMException or UnauthorizedAccessException)
        {
            // Windows or the driver may not expose individual counters.
        }
        return result;
    }

    [DllImport("kernel32.dll")]
    [return: MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
    private static extern bool GlobalMemoryStatusEx(ref MemoryStatus memory);

    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryStatus
    {
        public uint Length;
        public uint MemoryLoad;
        public ulong TotalPhysical;
        public ulong AvailablePhysical;
        public ulong TotalPageFile;
        public ulong AvailablePageFile;
        public ulong TotalVirtual;
        public ulong AvailableVirtual;
        public ulong AvailableExtendedVirtual;
    }
}
