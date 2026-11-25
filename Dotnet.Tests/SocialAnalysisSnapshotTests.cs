using System;
using System.Linq;
using System.Text.Json;
using Xunit;

namespace VRCX.Tests;

public class SocialAnalysisSnapshotTests
{
    private const string Fixture = """
        {"mode":"local","tables":{
          "world_activity":[["2026-11-01","world_010203040506",1,50],["2026-11-08","world_010203040506",2,80]],
          "shared_activity":[["2026-11-01","person_010203040506","world_010203040506",1,25],
                             ["2026-11-08","person_010203040506","world_010203040506",2,60]]
        }}
        """;

    [Fact]
    public void SupportsJoinsCtesWindowsAndAggregatesOnSnapshot()
    {
        using var snapshot = new SocialAnalysisSnapshot(Fixture);
        using var result = JsonDocument.Parse(snapshot.Query("""
            WITH matched AS (
                SELECT s.day, s.minutes, w.visits
                FROM shared_activity s JOIN world_activity w USING (day, world_key)
            )
            SELECT day, sum(minutes) OVER (ORDER BY day) AS running_minutes, visits
            FROM matched ORDER BY day
            """));
        var rows = result.RootElement.GetProperty("rows");
        Assert.Equal(2, rows.GetArrayLength());
        Assert.Equal(85, rows[1][1].GetInt64());
        Assert.Equal(2, rows[1][2].GetInt64());
    }

    [Fact]
    public void CloudSnapshotCanRankPeopleByRecordedTimeAcrossWorlds()
    {
        using var snapshot = new SocialAnalysisSnapshot("""
            {"mode":"cloud","tables":{"person_activity":[
                ["2026-11-22","person_010203040506",1,60,0],
                ["2026-11-23","person_010203040506",2,30,0],
                ["2026-11-23","person_010203040507",1,null,1]]}}
            """);
        using var result = JsonDocument.Parse(snapshot.Query("""
            SELECT person_key, minutes, incomplete_meetings FROM person_activity
            WHERE day = '2026-11-23' AND minutes IS NOT NULL ORDER BY minutes DESC LIMIT 1
            """));
        var row = Assert.Single(result.RootElement.GetProperty("rows").EnumerateArray());
        Assert.Equal("person_010203040506", row[0].GetString());
        Assert.Equal(30, row[1].GetInt64());
    }

    [Theory]
    [InlineData("""{"mode":"cloud","tables":{"my_groups":[["group_010203040506",1247,2]]}}""")]
    [InlineData("""{"mode":"cloud","tables":{"group_calendar_events":[["event_010203040506","group_010203040506","2026-11-30",3,1185,null,1,7,0]]}}""")]
    [InlineData("""{"mode":"cloud","tables":{"group_calendar_events":[["event_010203040506","group_010203040506","2026-11-30",3,null,75,1,7,0]]}}""")]
    [InlineData("""{"mode":"cloud","tables":{"group_calendar_events":[["event_010203040506","group_010203040506","2026-11-30",3,null,null,1,7,1]]}}""")]
    public void RejectsLocalOnlyCalendarAndGroupDetailsInCloudSnapshots(string payload)
    {
        Assert.Throws<ArgumentException>(() => new SocialAnalysisSnapshot(payload));
    }

    [Fact]
    public void JoinsGroupsAndCalendarEventsUsingAnonymousKeys()
    {
        using var snapshot = new SocialAnalysisSnapshot("""
            {"mode":"local","tables":{
                "my_groups":[["group_010203040506",1247,2]],
                "group_calendar_events":[["event_010203040506","group_010203040506","2026-11-30",3,1185,75,1,7,1]]}}
            """);
        using var result = JsonDocument.Parse(snapshot.Query("""
            SELECT event_key, start_minute FROM group_calendar_events JOIN my_groups USING(group_key) WHERE followed = 1
            """));
        Assert.Equal("event_010203040506", result.RootElement.GetProperty("rows")[0][0].GetString());
        Assert.Equal(1185, result.RootElement.GetProperty("rows")[0][1].GetInt32());
    }

    [Theory]
    [InlineData("cloud", 0)]
    [InlineData("cloud", 3)]
    [InlineData("local", 4)]
    public void RejectsPresenceStatesOutsideTheAllowedDisclosure(string mode, int state)
    {
        var payload = $$$"""
            {"mode":"{{{mode}}}","tables":{"friend_presence":[["person_010203040506",{{{state}}}]]}}
            """;
        Assert.Throws<ArgumentException>(() => new SocialAnalysisSnapshot(payload));
    }

    [Fact]
    public void CloudPresenceCanQueryAliasesAndAggregateOfflineTotals()
    {
        using var snapshot = new SocialAnalysisSnapshot("""
            {"mode":"cloud","tables":{
                "friend_presence":[["person_010203040506",1]],
                "friend_presence_totals":[[0,3],[1,1],[2,0],[3,0]]}}
            """);
        using var result = JsonDocument.Parse(snapshot.Query("SELECT friends FROM friend_presence_totals WHERE state = 0"));
        Assert.Equal(3, result.RootElement.GetProperty("rows")[0][0].GetInt64());
    }

    [Fact]
    public void FriendLocationsAllowVisibleWorldAliasesAndHiddenMarkers()
    {
        using var snapshot = new SocialAnalysisSnapshot("""
            {"mode":"cloud","tables":{"friend_locations":[
                ["person_010203040506","world_010203040507",0,1],
                ["person_010203040507",null,1,null]]}}
            """);
        using var result = JsonDocument.Parse(snapshot.Query(
            "SELECT world_key, room_type FROM friend_locations WHERE location_state = 0"));
        var row = Assert.Single(result.RootElement.GetProperty("rows").EnumerateArray());
        Assert.Equal("world_010203040507", row[0].GetString());
        Assert.Equal(1, row[1].GetInt32());
    }

    [Fact]
    public void AccountSummaryTablesAcceptOnlyDeidentifiedKeys()
    {
        const string payload = """
            {"mode":"cloud","tables":{
                "current_room":[["world_010203040506",4,5,2,20]],
                "avatar_usage":[["avatar_010203040506","2026-11-25",130]],
                "favorite_groups":[["collection_010203040506",2,0,12,25]]}}
            """;
        using var snapshot = new SocialAnalysisSnapshot(payload);
        using var result = JsonDocument.Parse(snapshot.Query("SELECT capacity - count FROM favorite_groups"));
        Assert.Equal(13, result.RootElement.GetProperty("rows")[0][0].GetInt32());
        Assert.Throws<ArgumentException>(() => new SocialAnalysisSnapshot(
            payload.Replace("avatar_010203040506", "avtr_private", StringComparison.Ordinal)));
    }

    [Fact]
    public void FavoriteMembershipAndSessionEventsCanBeQueriedWithoutRawIdentifiers()
    {
        const string payload = """
            {"mode":"cloud","tables":{
                "favorite_entries":[["collection_010203040506","world_010203040506",null,null,null]],
                "game_sessions":[["visit_010203040506","world_010203040506","2026-11-24",3,1,22,0]],
                "game_session_events":[["visit_010203040506","2026-11-24",1,1,"media_010203040506"]]}}
            """;
        using var snapshot = new SocialAnalysisSnapshot(payload);
        using var result = JsonDocument.Parse(snapshot.Query("""
            SELECT f.collection_key, e.media_key FROM favorite_entries f
            JOIN game_sessions s USING(world_key) JOIN game_session_events e USING(visit_key)
            """));
        var row = Assert.Single(result.RootElement.GetProperty("rows").EnumerateArray());
        Assert.Equal("collection_010203040506", row[0].GetString());
        Assert.Equal("media_010203040506", row[1].GetString());
        Assert.Throws<ArgumentException>(() => new SocialAnalysisSnapshot(
            payload.Replace("media_010203040506", "https://private.test/play", StringComparison.Ordinal)));
    }

    [Theory]
    [InlineData("""["person_010203040506","wrld_actual:12345",0,1]""")]
    [InlineData("""["person_010203040506","world_010203040507",1,null]""")]
    [InlineData("""["person_010203040506",null,0,null]""")]
    [InlineData("""["person_010203040506",null,2,1]""")]
    public void FriendLocationsRejectRawOrInconsistentLocations(string row)
    {
        Assert.Throws<ArgumentException>(() => new SocialAnalysisSnapshot(
            $$$"""{"mode":"cloud","tables":{"friend_locations":[{{{row}}}]}}"""));
    }

    [Fact]
    public void NewCloudDatasetsCanJoinOnAliasesButCannotIncludeAlbumRows()
    {
        using var snapshot = new SocialAnalysisSnapshot("""
            {"mode":"cloud","tables":{
                "world_directory":[["world_010203040506",0,1,0,40,2,32]],
                "world_collection":[["world_010203040506"]],
                "live_group_rooms":[["group_010203040506","world_010203040506",2]],
                "public_events":[["event_010203040506","group_010203040506","2026-11-26",3,9]],
                "play_timeline":[["2026-11-24",3,1,30,0]],
                "social_counts":[["2026-11-23",2,4]]}}
            """);
        using var result = JsonDocument.Parse(snapshot.Query("""
            SELECT count(*) FROM world_directory JOIN world_collection USING(world_key)
            JOIN live_group_rooms USING(world_key) JOIN public_events USING(group_key)
            WHERE quest = 1 AND tag_mask & 32 = 32
            """));
        Assert.Equal(1, result.RootElement.GetProperty("rows")[0][0].GetInt64());
        Assert.Throws<ArgumentException>(() => new SocialAnalysisSnapshot("""
            {"mode":"cloud","tables":{"screenshot_activity":[["2026-11-24",10,2]]}}
            """));
    }

    [Theory]
    [InlineData("UPDATE world_activity SET visits=0")]
    [InlineData("DELETE FROM world_activity")]
    [InlineData("CREATE TABLE sample (x TEXT)")]
    [InlineData("ATTACH DATABASE ':memory:' AS outside_scope")]
    [InlineData("PRAGMA query_only=OFF")]
    [InlineData("SELECT name FROM sqlite_schema")]
    [InlineData("SELECT * FROM gamelog_location")]
    [InlineData("SELECT randomblob(20)")]
    [InlineData("SELECT * FROM world_activity; SELECT * FROM shared_activity")]
    [InlineData("SELECT * FROM world_activity; DELETE FROM shared_activity")]
    public void RejectsSqlOutsideTheReadOnlySnapshot(string sql)
    {
        using var snapshot = new SocialAnalysisSnapshot(Fixture);
        using var result = JsonDocument.Parse(snapshot.Query(sql));
        Assert.Equal("query_rejected", result.RootElement.GetProperty("error").GetString());
        using var valid = JsonDocument.Parse(snapshot.Query("SELECT count(*) FROM shared_activity"));
        Assert.Equal(2, valid.RootElement.GetProperty("rows")[0][0].GetInt64());
    }

    [Fact]
    public void InterruptsExpensiveQueriesAndBoundsResults()
    {
        using var snapshot = new SocialAnalysisSnapshot(Fixture);
        using var timeout = JsonDocument.Parse(snapshot.Query("""
            WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM counter WHERE n < 100000000)
            SELECT avg(n) FROM counter
            """));
        Assert.Equal("query_timeout", timeout.RootElement.GetProperty("error").GetString());
        using var bounded = JsonDocument.Parse(snapshot.Query("""
            WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM counter WHERE n < 300)
            SELECT n FROM counter
            """));
        Assert.True(bounded.RootElement.GetProperty("truncated").GetBoolean());
        Assert.Equal(80, bounded.RootElement.GetProperty("rows").GetArrayLength());
        var largeString = string.Concat(Enumerable.Repeat("abcdef", 100));
        using var clipped = JsonDocument.Parse(snapshot.Query($"SELECT '{largeString}'"));
        Assert.True(clipped.RootElement.GetProperty("clippedCells").GetBoolean());
        Assert.Equal(200, clipped.RootElement.GetProperty("rows")[0][0].GetString().Length);
    }

    [Theory]
    [InlineData("""{"mode":"local","tables":{"room_encounters":[["visit_010203040506","Example Person",20]]}}""")]
    [InlineData("""{"mode":"cloud","tables":{"world_favorites":[["world_010203040506","2026-11-01"]]}}""")]
    [InlineData("""{"mode":"cloud","tables":{"room_visits":[["visit_010203040506","world_010203040506","2026-11-01","2026-11-01T12:00Z",20]]}}""")]
    public void RejectsRawFieldsAndLocalOnlyCloudTables(string payload)
    {
        Assert.Throws<ArgumentException>(() => new SocialAnalysisSnapshot(payload));
    }
}
