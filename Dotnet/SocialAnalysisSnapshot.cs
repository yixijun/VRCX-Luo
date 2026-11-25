#nullable enable

using System;
using System.Collections.Generic;
using System.Data.SQLite;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace VRCX;

internal sealed class SocialAnalysisSnapshot : IDisposable
{
    private const int RowLimit = 80;
    private const int ResultLimit = 9_000;
    private static readonly Regex Alias = new("^(world|person|visit|group|event|avatar|collection|media)_[a-f0-9]{12}$", RegexOptions.CultureInvariant);
    private static readonly Dictionary<string, string[]> Tables = new(StringComparer.OrdinalIgnoreCase)
    {
        ["world_activity"] = ["day", "world_key", "visits", "minutes"],
        ["shared_activity"] = ["day", "person_key", "world_key", "meetings", "minutes"],
        ["person_activity"] = ["day", "person_key", "meetings", "minutes", "incomplete_meetings"],
        ["friend_activity"] = ["day", "person_key", "online_events", "offline_events"],
        ["friend_presence"] = ["person_key", "state"],
        ["friend_presence_totals"] = ["state", "friends"],
        ["friend_locations"] = ["person_key", "world_key", "location_state", "room_type"],
        ["current_room"] = ["world_key", "room_type", "players", "friends", "minutes"],
        ["avatar_usage"] = ["avatar_key", "day", "wear_minutes"],
        ["favorite_groups"] = ["collection_key", "kind", "storage", "count", "capacity"],
        ["favorite_entries"] = ["collection_key", "world_key", "avatar_key", "person_key", "has_usage_record"],
        ["game_sessions"] = ["visit_key", "world_key", "day", "start_period", "visit_order", "minutes", "started_before_range"],
        ["game_session_events"] = ["visit_key", "day", "event_order", "event_kind", "media_key"],
        ["my_groups"] = ["group_key", "member_count", "size_band"],
        ["group_calendar_events"] = ["event_key", "group_key", "day", "start_period", "start_minute", "duration_minutes", "followed", "category", "access_level"],
        ["public_events"] = ["event_key", "group_key", "day", "start_period", "category"],
        ["live_group_rooms"] = ["group_key", "world_key", "people_band"],
        ["world_directory"] = ["world_key", "pc", "quest", "ios", "capacity", "people_band", "tag_mask"],
        ["world_collection"] = ["world_key"],
        ["play_timeline"] = ["day", "start_period", "room_entries", "minutes", "incomplete_entries"],
        ["social_counts"] = ["day", "kind", "count"],
        ["screenshot_activity"] = ["day", "photos", "starred"],
        ["world_favorites"] = ["world_key", "saved_day"],
        ["room_visits"] = ["visit_key", "world_key", "day", "started_at", "minutes"],
        ["room_encounters"] = ["visit_key", "person_key", "minutes"]
    };
    private static readonly HashSet<string> CloudTables = new(StringComparer.OrdinalIgnoreCase)
    {
        "world_activity", "shared_activity", "person_activity", "friend_activity",
        "friend_presence", "friend_presence_totals", "friend_locations", "my_groups", "group_calendar_events",
        "current_room", "avatar_usage", "favorite_groups", "favorite_entries", "game_sessions", "game_session_events",
        "public_events", "live_group_rooms", "world_directory", "world_collection", "play_timeline", "social_counts"
    };
    private static readonly HashSet<string> Functions = new(StringComparer.OrdinalIgnoreCase)
    {
        "abs", "avg", "cast", "ceil", "ceiling", "coalesce", "count", "cume_dist", "date",
        "datetime", "dense_rank", "first_value", "floor", "glob", "ifnull", "iif", "instr",
        "julianday", "lag", "last_value", "lead", "length", "like", "lower", "ltrim", "max",
        "min", "nth_value", "ntile", "nullif", "percent_rank", "rank", "replace", "round",
        "row_number", "rtrim", "sign", "strftime", "substr", "substring", "sum", "timediff",
        "total", "trim", "typeof", "unixepoch", "upper"
    };
    private readonly SQLiteConnection database = new("Data Source=:memory:;Pooling=False");
    private readonly HashSet<string> allowedTables = new(StringComparer.OrdinalIgnoreCase);
    private Stopwatch? clock;

    internal SocialAnalysisSnapshot(string payload)
    {
        if (payload.Length is 0 or > 12_000_000)
            throw new ArgumentException("invalid_snapshot");
        using var document = JsonDocument.Parse(payload, new JsonDocumentOptions { MaxDepth = 6 });
        var root = document.RootElement;
        var mode = root.GetProperty("mode").GetString();
        if (mode is not ("local" or "cloud"))
            throw new ArgumentException("invalid_snapshot");
        var tables = root.GetProperty("tables");

        try
        {
            database.Open();
            Execute("PRAGMA temp_store=MEMORY");
            using (var transaction = database.BeginTransaction())
            {
                foreach (var table in tables.EnumerateObject())
                {
                    if (!Tables.TryGetValue(table.Name, out var columns) || !allowedTables.Add(table.Name) ||
                        (mode == "cloud" && !CloudTables.Contains(table.Name)) ||
                        table.Value.GetArrayLength() > 50_000)
                        throw new ArgumentException("invalid_snapshot");
                    Load(table.Name, columns, table.Value, transaction, mode == "cloud");
                }
                transaction.Commit();
            }
            database.SetLimitOption(SQLiteLimitOpsEnum.SQLITE_LIMIT_LENGTH, 32_768);
            database.SetLimitOption(SQLiteLimitOpsEnum.SQLITE_LIMIT_SQL_LENGTH, 24_000);
            database.SetLimitOption(SQLiteLimitOpsEnum.SQLITE_LIMIT_ATTACHED, 0);
            Execute("PRAGMA query_only=ON");
            database.Authorize += Authorize;
            database.ProgressOps = 1_000;
            database.Progress += (_, args) =>
            {
                if (clock?.ElapsedMilliseconds >= 800)
                    args.ReturnCode = SQLiteProgressReturnCode.Interrupt;
            };
        }
        catch
        {
            database.Dispose();
            throw;
        }
    }

    private void Load(string name, string[] columns, JsonElement rows, SQLiteTransaction transaction, bool cloud)
    {
        using var command = database.CreateCommand();
        command.Transaction = transaction;
        var definitions = columns.Select(column => column + (IsText(column) ? " TEXT" : " INTEGER"));
        command.CommandText = $"CREATE TABLE {name} ({string.Join(",", definitions)})";
        command.ExecuteNonQuery();
        var args = columns.Select((_, index) => "@value" + index).ToArray();
        command.CommandText = $"INSERT INTO {name} VALUES ({string.Join(",", args)})";
        foreach (var arg in args)
            command.Parameters.Add(new SQLiteParameter(arg, DBNull.Value));
        var friendLocations = name.Equals("friend_locations", StringComparison.OrdinalIgnoreCase);
        var favoriteEntries = name.Equals("favorite_entries", StringComparison.OrdinalIgnoreCase);
        foreach (var row in rows.EnumerateArray())
        {
            if (row.GetArrayLength() != columns.Length)
                throw new ArgumentException("invalid_snapshot");
            for (var i = 0; i < columns.Length; i++)
            {
                var value = ReadValue(row[i], columns[i]);
                var permitted = columns[i] switch
                {
                    "state" => value is int state && state <= 3 &&
                        (!cloud || !name.Equals("friend_presence", StringComparison.OrdinalIgnoreCase) || state is 1 or 2),
                    "location_state" => value is int locationState && locationState <= 4,
                    "room_type" => value is DBNull || value is int roomType && roomType <= 7,
                    "member_count" or "duration_minutes" => !cloud || value is DBNull,
                    "size_band" => value is DBNull || value is int size && size <= 3,
                    "start_period" => value is int period && period <= 3,
                    "start_minute" => value is DBNull || !cloud && value is int minute && minute <= 1439,
                    "followed" => value is DBNull or 0 or 1,
                    "has_usage_record" => value is DBNull or 0 or 1,
                    "started_before_range" or "event_kind" => value is 0 or 1,
                    "category" => value is int category && category <= 12,
                    "kind" => value is int kind && kind <= 6,
                    "people_band" => value is DBNull || value is int band && band <= 4,
                    "tag_mask" => value is DBNull || value is int mask && mask <= 63,
                    "pc" or "quest" or "ios" => value is DBNull or 0 or 1,
                    "access_level" => value is 0 || !cloud && value is 1,
                    _ => true
                };
                if (!permitted)
                    throw new ArgumentException("invalid_snapshot");
                command.Parameters[i].Value = value;
            }
            if (friendLocations)
            {
                var visible = command.Parameters[2].Value is 0;
                var hasWorld = command.Parameters[1].Value is not DBNull;
                if (command.Parameters[0].Value is DBNull || visible != hasWorld ||
                    (!visible && command.Parameters[3].Value is not DBNull))
                    throw new ArgumentException("invalid_snapshot");
            }
            if (favoriteEntries)
            {
                var hasAvatar = command.Parameters[2].Value is not DBNull;
                var count = Enumerable.Range(1, 3).Count(index => command.Parameters[index].Value is not DBNull);
                if (count != 1 || command.Parameters[0].Value is DBNull ||
                    (!hasAvatar && command.Parameters[4].Value is not DBNull))
                    throw new ArgumentException("invalid_snapshot");
            }
            command.ExecuteNonQuery();
        }
    }

    private static bool IsText(string column) =>
        column.EndsWith("_key", StringComparison.Ordinal) || column is "day" or "saved_day" or "started_at";

    private static object ReadValue(JsonElement value, string column)
    {
        if (value.ValueKind == JsonValueKind.Null)
            return DBNull.Value;
        if (!IsText(column) && value.TryGetInt32(out var count) && count >= 0)
            return count;
        if (value.ValueKind == JsonValueKind.String && value.GetString() is { Length: <= 23 } text)
        {
            if (column.EndsWith("_key", StringComparison.Ordinal) &&
                text.StartsWith(column[..^3], StringComparison.Ordinal) && Alias.IsMatch(text))
                return text;
            if (column is "day" or "saved_day" &&
                DateOnly.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
                return text;
            if (column == "started_at" && DateTime.TryParseExact(text, "yyyy-MM-dd'T'HH:mm'Z'",
                    CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
                return text;
        }
        throw new ArgumentException("invalid_snapshot");
    }

    private void Execute(string sql)
    {
        using var command = new SQLiteCommand(sql, database);
        command.ExecuteNonQuery();
    }

    private void Authorize(object? sender, AuthorizerEventArgs args)
    {
        var allowed = args.ActionCode switch
        {
            SQLiteAuthorizerActionCode.Select or SQLiteAuthorizerActionCode.Recursive => true,
            // SQLite omits the database name for reads that do not reference a column (for example COUNT(*)).
            SQLiteAuthorizerActionCode.Read => args.Argument1 is { } table && allowedTables.Contains(table) &&
                (args.Database == "main" || (string.IsNullOrEmpty(args.Database) && string.IsNullOrEmpty(args.Argument2))),
            SQLiteAuthorizerActionCode.Function => (args.Argument2 ?? args.Argument1) is { } function && Functions.Contains(function),
            _ => false
        };
        args.ReturnCode = allowed ? SQLiteAuthorizerReturnCode.Ok : SQLiteAuthorizerReturnCode.Deny;
    }

    internal string Query(string sql)
    {
        if (sql.Length is 0 or > 6_000 || sql.Contains('\0'))
            return JsonSerializer.Serialize(new { error = "query_rejected" });
        clock = Stopwatch.StartNew();
        try
        {
            using var command = new SQLiteCommand(sql, database);
            using var reader = command.ExecuteReader();
            if (reader.FieldCount is < 1 or > 20)
                return JsonSerializer.Serialize(new { error = "query_rejected" });
            var columns = Enumerable.Range(0, reader.FieldCount)
                .Select(index => Clip(reader.GetName(index), 100)).ToArray();
            var rows = new List<object?[]>();
            var size = JsonSerializer.Serialize(columns).Length;
            var truncated = false;
            var clippedCells = false;
            while (reader.Read())
            {
                var row = new object?[columns.Length];
                for (var index = 0; index < row.Length; index++)
                {
                    var value = reader.GetValue(index);
                    if (value is string { Length: > 200 }) clippedCells = true;
                    row[index] = value switch
                    {
                        string text => Clip(text, 200),
                        long integer => integer,
                        int integer => integer,
                        double number when double.IsFinite(number) => number,
                        _ => null
                    };
                }
                size += JsonSerializer.Serialize(row).Length;
                if (rows.Count >= RowLimit || size > ResultLimit)
                {
                    truncated = true;
                    break;
                }
                rows.Add(row);
            }
            if (reader.NextResult())
                return JsonSerializer.Serialize(new { error = "query_rejected" });
            return JsonSerializer.Serialize(new { columns, rows, truncated, clippedCells });
        }
        catch (SQLiteException)
        {
            return JsonSerializer.Serialize(new
            {
                error = clock.ElapsedMilliseconds >= 800 ? "query_timeout" : "query_rejected"
            });
        }
        finally
        {
            clock = null;
        }
    }

    private static string Clip(string text, int limit) => text.Length <= limit ? text : text[..limit];
    public void Dispose() => database.Dispose();
}
