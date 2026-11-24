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
