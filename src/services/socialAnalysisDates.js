export function analysisDay(timestamp) {
    const date = new Date(timestamp);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

export function analysisCalendar(now = Date.now()) {
    const date = new Date(now);
    const today = analysisDay(now);
    date.setDate(date.getDate() - 1);
    const yesterday = analysisDay(date.getTime());
    return { today, yesterday };
}

export function recentAnalysisRange(now = Date.now()) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime());
    start.setDate(start.getDate() - 364);
    end.setDate(end.getDate() + 1);
    return { from: start.toISOString(), to: end.toISOString() };
}

export function analysisRecentDays(from, through) {
    const today = analysisDay(Date.now());
    through ??= today;
    const parse = (day) => {
        const date = new Date(`${day}T00:00:00Z`);
        return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? date.getTime() : NaN;
    };
    const end = parse(through);
    if (!Number.isFinite(end) || through > today) return null;
    from ??= new Date(end - 6 * 86_400_000).toISOString().slice(0, 10);
    const days = (end - parse(from)) / 86_400_000;
    return days >= 0 && days < 31 ? { from, through } : null;
}
