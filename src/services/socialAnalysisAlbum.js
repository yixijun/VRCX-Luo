import { screenshotCaptureTime, screenshotDayKey, screenshotFileTime } from '../shared/utils/screenshotAlbumDates';
import { analysisRecentDays } from './socialAnalysisDates';

let requestedPhoto = null;
export function stageAnalysisAlbumPhoto(id) {
    requestedPhoto = id;
}

export function takeAnalysisAlbumPhoto() {
    const photo = requestedPhoto;
    requestedPhoto = null;
    return photo;
}

export async function findAnalysisAlbumPhotos(
    { from, through, starred_only: starredOnly, offset = 0 },
    { selector, register, assertActive }
) {
    const range = analysisRecentDays(from, through);
    if (!range) return { error: 'invalid_photo_date_range' };
    assertActive();
    const [source, { starredIds }, paths] = await Promise.all([
        AppApi.ListScreenshotAlbum().then(JSON.parse),
        AppApi.GetScreenshotAlbumFavorites().then(JSON.parse),
        selector ? AppApi.FindScreenshotsBySearch(selector.term, selector.mode).then(JSON.parse) : null
    ]);
    assertActive();
    const stars = new Set(starredIds);
    const matching = paths && new Set(paths);
    const candidates = source.filter((photo) =>
        (!starredOnly || stars.has(photo.id)) && (!matching || matching.has(photo.sourceFile)));
    const metadata = new Map();
    const withoutFilenameDate = candidates.filter((photo) => !Number.isFinite(screenshotFileTime(photo.fileName)));
    const metadataLimit = 240;
    for (let index = 0; index < Math.min(withoutFilenameDate.length, metadataLimit); index += 48) {
        const ids = withoutFilenameDate.slice(index, index + 48).map((photo) => photo.id);
        const dates = JSON.parse(await AppApi.GetScreenshotAlbumDates(JSON.stringify(ids)));
        assertActive();
        for (const [key, date] of Object.entries(dates)) metadata.set(key, date);
    }
    const rows = candidates.flatMap((photo) => {
        const time = screenshotCaptureTime(photo, metadata.get(photo.id));
        const day = screenshotDayKey(time);
        return day >= range.from && day <= range.through ? [{ photo, day, time }] : [];
    }).sort((a, b) => b.time - a.time);
    const pageSize = 20;
    return {
        photos: rows.slice(offset, offset + pageSize).map(({ photo, day }) => ({
            photoKey: register(photo.id, day), day, starred: stars.has(photo.id)
        })),
        coverage: {
            total: rows.length,
            nextOffset: offset + pageSize < rows.length ? offset + pageSize : null,
            limitedMetadataDates: withoutFilenameDate.length > metadataLimit,
            scope: 'device_album'
        }
    };
}
