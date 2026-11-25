export function screenshotFileTime(fileName) {
    const match = fileName?.match(
        /(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})(?:\.(\d{1,3}))?/
    );
    if (!match) return NaN;

    const [, day, hours, minutes, seconds, fraction = '0'] = match;
    return Date.parse(
        `${day}T${hours}:${minutes}:${seconds}.${fraction.padEnd(3, '0')}`
    );
}

export function screenshotCaptureTime(photo, metadataTime) {
    return [
        screenshotFileTime(photo?.fileName),
        Date.parse(metadataTime),
        Date.parse(photo?.modifiedUtc)
    ].find(Number.isFinite);
}

export function screenshotDayKey(timestamp) {
    if (!Number.isFinite(timestamp)) return '';
    const day = new Date(timestamp);
    return [
        day.getFullYear(),
        String(day.getMonth() + 1).padStart(2, '0'),
        String(day.getDate()).padStart(2, '0')
    ].join('-');
}
