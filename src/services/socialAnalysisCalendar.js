import groupRequest from '../api/group';

const pageSize = 100;
const maxPagesPerMonth = 3;

function monthsInRange(range) {
    const month = new Date(range.from);
    month.setDate(1);
    const end = Date.parse(range.to);
    const months = [];
    while (month.getTime() < end) {
        const year = month.getFullYear();
        const number = String(month.getMonth() + 1).padStart(2, '0');
        // The calendar API uses the local month, with a literal Z, just like the calendar view.
        months.push(`${year}-${number}-01T00:00:00Z`);
        month.setMonth(month.getMonth() + 1);
    }
    return months;
}

export async function readSocialAnalysisCalendar(range, assertAccount) {
    const events = new Map();
    const followed = new Set();
    const coverage = {};
    const endpoints = {
        calendar: (params) => groupRequest.getGroupCalendars(params),
        following: (params) => groupRequest.getFollowingGroupCalendars(params)
    };
    const months = monthsInRange(range);
    await Promise.all(
        Object.entries(endpoints).map(async ([name, getPage]) => {
            let complete = true;
            let available = false;
            for (const date of months) {
                let offset = 0;
                for (let page = 0; page < maxPagesPerMonth; page++) {
                    assertAccount();
                    let response;
                    try {
                        response = await getPage({ date, n: pageSize, offset });
                    } catch {
                        assertAccount();
                        complete = false;
                        break;
                    }
                    assertAccount();
                    if (!Array.isArray(response?.results)) {
                        complete = false;
                        break;
                    }
                    available = true;
                    for (const event of response.results) {
                        if (!event?.id) continue;
                        if (name === 'following') followed.add(event.id);
                        if (name === 'calendar' || !events.has(event.id))
                            events.set(event.id, event);
                    }
                    if (
                        response.results.length === 0 ||
                        response.hasNext === false ||
                        (response.hasNext === undefined &&
                            response.results.length < pageSize)
                    )
                        break;
                    if (page === maxPagesPerMonth - 1) complete = false;
                    offset += response.results.length;
                }
            }
            coverage[name] = complete
                ? 'complete'
                : available
                  ? 'partial'
                  : 'unavailable';
        })
    );
    assertAccount();
    return { events, followed, coverage };
}
